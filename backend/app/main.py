from datetime import date, timedelta
import asyncio, hashlib, hmac, secrets, time, os, json
from types import SimpleNamespace
from collections import defaultdict, deque
from typing import Literal, Annotated
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, WebSocket, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
from shapely.geometry import shape
from sqlalchemy import select
from . import db, inventory as inv, routing as geo, interceptor as algo
from .inventory import require
from .interceptor import Trip, Coord
from . import simulation as sim

Vehicle = Literal["car", "bike"]
version = 0


def changed():
    global version
    version += 1


def sweep():
    with db.write() as c:
        if inv.expire(c):
            changed()


@asynccontextmanager
async def startup(app):
    db.init()

    async def run():
        while True:
            await asyncio.sleep(2)
            await asyncio.to_thread(sweep)

    task = asyncio.create_task(run())
    yield
    task.cancel()


app = FastAPI(title="ParkFlow AI", version="1.0", lifespan=startup)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv(
        "CORS_ORIGINS", "http://127.0.0.1:5177,http://localhost:5177"
    ).split(","),
    allow_methods=["GET", "POST", "DELETE", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-Role", "X-Mode"],
)
limits = defaultdict(deque)


@app.middleware("http")
async def rate(req: Request, call_next):
    if req.method != "OPTIONS":
        auth = req.url.path.startswith("/api/auth/") and req.method == "POST"
        bucket = limits[req.client.host, auth]
        now = time.monotonic()
        while bucket and bucket[0] < now - 60:
            bucket.popleft()
        if len(bucket) >= (15 if auth else 600):
            return JSONResponse(
                {"detail": "Too many requests. Try again shortly."}, 429
            )
        bucket.append(now)
    response = await call_next(req)
    if (
        req.method in ("POST", "PATCH", "DELETE")
        and response.status_code < 300
        and not req.url.path.startswith(
            (
                "/api/routes",
                "/api/interceptor/check",
                "/api/interceptor/recommend",
                "/api/simulation",
            )
        )
    ):
        changed()
    return response


def actor(req: Request):
    mode = "live" if db.PROD or req.headers.get("x-mode") == "live" else "demo"
    with db.engine.connect() as c:
        if mode == "demo":
            role = req.headers.get("x-role", "driver")
            require(role in ("driver", "admin", "operator"))
            u = c.execute(
                select(db.users).where(db.users.c.email == role + "@demo.local")
            ).one()
        else:
            digest = hashlib.sha256(
                req.headers.get("Authorization", "").removeprefix("Bearer ").encode()
            ).hexdigest()
            u = c.execute(
                select(db.users)
                .join(db.tokens)
                .where(db.tokens.c.digest == digest, db.tokens.c.expires > time.time())
            ).first()
            require(u, "Sign in for live mode", 401)
        return SimpleNamespace(id=u.id, role=u.role, mode=mode, email=u.email)


User = Annotated[SimpleNamespace, Depends(actor)]


def admin(u):
    require(u.role == "admin")


def operator(u):
    require(u.role in ("operator", "admin"))


class Auth(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=240)
    password: str = Field(min_length=10, max_length=160)


@app.post("/api/auth/register")
def register(p: Auth):
    with db.write() as c:
        require(
            not c.scalar(
                select(db.users.c.id).where(db.users.c.email == p.email.lower())
            ),
            "Email already registered",
            409,
        )
        c.execute(
            db.users.insert().values(
                email=p.email.lower(), password=db.password(p.password), role="driver"
            )
        )
    return login(p)


@app.post("/api/auth/login")
def login(p: Auth):
    with db.write() as c:
        r = c.execute(
            select(db.users).where(db.users.c.email == p.email.lower())
        ).first()
        require(
            r
            and hmac.compare_digest(
                db.password(p.password, r.password.split(":")[0]), r.password
            ),
            "Incorrect credentials",
            401,
        )
        t = secrets.token_urlsafe(36)
        c.execute(
            db.tokens.insert().values(
                uid=r.id,
                digest=hashlib.sha256(t.encode()).hexdigest(),
                expires=time.time() + 28800,
            )
        )
        return dict(token=t, role=r.role)


@app.get("/api/auth/me")
def me(u: User):
    return vars(u)


@app.get("/api/health")
def health():
    return dict(ok=True, demo=not db.PROD)


@app.get("/api/city")
def city(u: User, vehicle: Vehicle = "car"):
    with db.engine.connect() as c:
        return {
            **inv.city(c, u.mode, vehicle),
            "places": db.fixture("destinations.json")
            + db.fixture("nagpur.json")["places"],
            "mapped": db.fixture("nagpur.json")["parking"],
        }


@app.post("/api/demo/neighbourhood")
def neighbourhood(q: Trip, u: User):
    require(u.mode == "demo" and not db.PROD)
    from .coverage import fill

    with db.write() as c:
        return {"added": fill(c, q.destination)}


@app.get("/api/parking")
def parking(u: User, vehicle: Vehicle = "car"):
    return city(u, vehicle)["hubs"]


@app.get("/api/parking/nearby")
def nearby(
    u: User, lat: float, lng: float, vehicle: Vehicle = "car", radius: int = 1500
):
    return sorted(
        [h for h in parking(u, vehicle) if geo.dist(h["point"], (lat, lng)) <= radius],
        key=lambda h: geo.dist(h["point"], (lat, lng)),
    )


@app.get("/api/parking/{i}")
@app.get("/api/parking/{i}/availability")
def details(i: int, u: User, vehicle: Vehicle = "car"):
    with db.engine.connect() as c:
        return inv.hub(c, u, i, vehicle)


@app.get("/api/parking/{i}/prediction")
def predict(
    i: int,
    u: User,
    vehicle: Vehicle = "car",
    temp: Annotated[float, Field(ge=-30, le=60)] = 32,
    rain: bool = False,
    hour: Annotated[int, Field(ge=0, le=23)] = 18,
):
    with db.engine.connect() as c:
        h = inv.hub(c, u, i, vehicle, include_rates=True)
    q = Trip(
        origin=h["point"],
        destination=h["point"],
        mode=u.mode,
        vehicle=vehicle,
        temp=temp,
        hour=hour,
        rain=rain,
    )
    return [dict(minutes=m, **algo.forecast(h, q, m)) for m in [0, 15, 30, 60]]


@app.get("/api/congestion/zones")
def zones(u: User):
    return city(u)["zones"]


@app.get("/api/traffic/rules")
def rules(u: User):
    return city(u)["rules"]


@app.get("/api/weather")
async def weather():
    return await geo.weather()


@app.post("/api/interceptor/check")
def check(q: Trip, u: User):
    return dict(zone=next(iter(algo.matching(zones(u), q.destination)), None))


@app.post("/api/interceptor/recommend")
@app.post("/api/routes/compare")
async def compare(q: Trip, u: User):
    q.mode = u.mode
    with db.engine.connect() as c:
        data = inv.city(c, u.mode, q.vehicle)
        if q.booking_code:
            b = inv.get(c, u, q.booking_code)
            require(b["uid"] == u.id and b["vehicle"] == q.vehicle)
            if b["status"] in ("held", "reserved") and b["expires"] > time.time():
                for h in data["hubs"]:
                    if h["id"] == b["hub"]:
                        h["own"] = True
    return await algo.compare(q, **data)


@app.post("/api/routes/{kind}")
async def route(kind: Literal["driving", "walking"], q: Trip, u: User):
    q.mode = u.mode
    walk = kind == "walking"
    rr = algo.valid_rules(rules(u), q)
    async with geo.httpx.AsyncClient(timeout=3) as client:
        return await geo.route(
            client,
            q.origin,
            q.destination,
            walk,
            zones(u),
            geo.blocked(rr, "walk" if walk else q.vehicle),
            u.mode == "live",
            q.access,
            json.dumps(rr),
            rules=rr,
            vehicle=q.vehicle,
        )


class Hold(BaseModel):
    hub: int
    vehicle: Vehicle = "car"
    eta: float = Field(10, ge=0, le=120)
    replace_code: str | None = Field(None, max_length=32)
    hour: int = Field(18, ge=0, le=23)
    day: int = Field(5, ge=0, le=6)


def allocate_locked(u, q, plan, original):
    """No network operations under the lock. Recheck costs and capacity after waiting."""
    with db.write() as c:
        fresh = inv.city(c, u.mode, q.vehicle)
        for k in ("settings", "zones", "rules"):
            require(fresh[k] == original[k], "Planning inputs changed. Retry.", 409)
        current = {h["id"]: h for h in fresh["hubs"]}
        valid = []
        now = algo.clock(q)
        rules = fresh["rules"]
        for prev in plan["options"]:
            old = prev["hub"]
            h = current.get(old["id"])
            if (
                not h
                or not h["available"]
                or h["closed"]
                or (u.mode == "live" and not h["verified"])
            ):
                continue
            if any(
                h[k] != old[k]
                for k in (
                    "entrance",
                    "exit",
                    "point",
                    "opens",
                    "closes",
                    "accessible",
                    "queue",
                )
            ):
                continue
            if prev["drive"]["seconds"] > 7200:
                continue
            arrival = now + timedelta(seconds=prev["drive"]["seconds"])
            if any(
                geo.prohibited(
                    prev["drive"]["points"], algo.valid_rules(rules, q, t), q.vehicle
                )
                for t in (now, arrival)
            ):
                continue
            if geo.prohibited(
                prev["walk"]["points"],
                algo.valid_rules(rules, q, arrival + timedelta(minutes=h["queue"])),
                "walk",
            ):
                continue
            opt = algo.score_option(
                h, q, prev["drive"], prev["walk"], fresh["settings"], now
            )
            if opt:
                valid.append(opt)
        require(valid, "No eligible inventory remains. Refresh the plan.", 409)
        choice = algo.rank(valid, q)[0]
        direct = plan["direct"]
        algo.compare_totals(
            valid,
            None if u.mode == "live" and direct and direct["estimated"] else direct,
        )
        request = Hold(
            hub=choice["hub"]["id"],
            vehicle=q.vehicle,
            eta=choice["drive"]["seconds"] / 60,
            hour=q.hour,
            day=q.day,
        )
        return dict(booking=inv.create(c, u, request, False), option=choice)


@app.post("/api/interceptor/allocate")
async def allocate(q: Trip, u: User):
    """Opt-in automatic allocation. No substitution on ordinary manual holds."""
    require(not q.booking_code, "Use replace_code for an existing trip", 409)
    q.mode = u.mode
    with db.engine.connect() as c:
        data = inv.city(c, u.mode, q.vehicle)
    plan = await algo.compare(q, **data)
    return await asyncio.to_thread(allocate_locked, u, q, plan, data)


@app.post("/api/holds")
@app.post("/api/reservations")
def hold(req: Request, p: Hold, u: User):
    with db.write() as c:
        return inv.create(c, u, p, req.url.path.endswith("reservations"))


@app.get("/api/reservations/{code}")
def booking(code: str, u: User):
    with db.engine.connect() as c:
        return inv.get(c, u, code)


@app.delete("/api/holds/{code}")
def release(code: str, u: User):
    return action(code, "cancel", u)


@app.post("/api/reservations/{code}/{act}")
def action(code: str, act: Literal["check-in", "check-out", "cancel"], u: User):
    with db.write() as c:
        return inv.change(c, u, code, act)


@app.get("/api/profile")
def profile(u: User):
    with db.engine.connect() as c:
        return dict(
            history=[
                dict(r)
                for r in c.execute(
                    select(db.bookings)
                    .where(db.bookings.c.uid == u.id)
                    .order_by(db.bookings.c.id.desc())
                ).mappings()
            ],
            rewards=[
                dict(r)
                for r in c.execute(
                    select(db.rewards).where(db.rewards.c.uid == u.id)
                ).mappings()
            ],
        )


@app.post("/api/rewards/{code}/{reason}")
def bonus(
    code: str, reason: Literal["walk", "report", "avoid"], u: User, count: int = 0
):
    with db.write() as c:
        b = inv.get(c, u, code)
        require(b["uid"] == u.id and b["status"] == "parked" and u.mode == "demo")
        if reason == "report":
            require(
                count == inv.hub(c, u, b["hub"], b["vehicle"])["available"],
                "Count differs from current inventory",
                409,
            )
        t = db.rewards
        r = c.execute(select(t).where(t.c.booking == b["id"])).one()
        if reason not in r.data:
            c.execute(
                t.update()
                .where(t.c.id == r.id)
                .values(data={**r.data, reason: 5}, points=r.points + 5)
            )
        return True


@app.get("/api/admin/analytics")
@app.get("/api/operator/dashboard")
def dashboard(req: Request, u: User, vehicle: Vehicle = "car"):
    if "/admin/" in req.url.path:
        admin(u)
    else:
        operator(u)
    with db.engine.connect() as c:
        return inv.dashboard(c, u, vehicle)


class Entry(BaseModel):
    hub: int
    vehicle: Vehicle = "car"


@app.post("/api/operator/{direction}")
def movement(direction: Literal["entry", "exit"], p: Entry, u: User):
    with db.write() as c:
        h = inv.hub(c, u, p.hub, p.vehicle)
        inv.manage(u, h)
        require(not h["closed"] or direction == "exit", "Facility closed", 409)
        inv.adjust(c, h, p.vehicle, h["occupied"] + (1 if direction == "entry" else -1))
        return True


Hour = Annotated[str, Field(pattern="^([01][0-9]|2[0-3]):[0-5][0-9]$")]


class HubPatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=120)
    opens: Hour | None = None
    closes: Hour | None = None
    price: int | None = Field(None, ge=0, le=10000)
    closed: bool | None = None
    occupied: int | None = Field(None, ge=0)
    vehicle: Vehicle = "car"
    verified: bool | None = None


@app.patch("/api/operator/parking/{i}")
def update(i: int, p: HubPatch, u: User):
    with db.write() as c:
        h = inv.hub(c, u, i, p.vehicle)
        inv.manage(u, h)
        if p.verified is not None:
            admin(u)
            require(u.mode == "live")
        if p.occupied is not None:
            inv.adjust(c, h, p.vehicle, p.occupied)
        t = db.hubs
        data = c.scalar(select(t.c.data).where(t.c.id == i))
        c.execute(
            t.update()
            .where(t.c.id == i)
            .values(
                data={
                    **data,
                    **p.model_dump(exclude_none=True, exclude={"occupied", "vehicle"}),
                }
            )
        )
        c.execute(
            db.meta.tables["audit_logs"]
            .insert()
            .values(uid=u.id, data={"hub": i, **p.model_dump(exclude_none=True)})
        )
        return True


class NewHub(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    point: Coord
    entrance: Coord | None = None
    exit: Coord | None = None
    area: str = Field(min_length=1, max_length=120)
    address: str = ""
    car: int = Field(ge=0, le=50000)
    bike: int = Field(ge=0, le=50000)
    price: int = Field(ge=0, le=10000)
    opens: Hour = "00:00"
    closes: Hour = "23:59"
    covered: bool = False
    accessible: bool = False
    cctv: bool = False
    ev: bool = False


@app.post("/api/parking")
def newhub(p: NewHub, u: User):
    operator(u)
    require(p.car + p.bike, "Positive capacity required", 422)
    p.entrance = p.entrance or p.point
    p.exit = p.exit or p.point
    with db.write() as c:
        return db.addhub(
            c,
            dict(
                **p.model_dump(),
                verified=False,
                queue=1,
                participating=True,
                operator=u.email,
                security=None,
                confidence=75,
                closed=False,
            ),
            u.id,
            u.mode,
        )


class Geometry(BaseModel):
    geometry: dict

    @model_validator(mode="after")
    def validate_shape(self):
        try:
            g = shape(self.geometry)
        except Exception:
            raise ValueError("Provide GeoJSON geometry")
        if (
            g.has_z
            or not (
                -180 <= g.bounds[0] <= g.bounds[2] <= 180
                and -90 <= g.bounds[1] <= g.bounds[3] <= 90
            )
            or not g.is_valid
            or g.is_empty
            or g.geom_type not in ("Polygon", "LineString")
            or (isinstance(self, Zone) and g.geom_type != "Polygon")
        ):
            raise ValueError("Invalid geometry")
        return self


class Zone(Geometry):
    name: str = Field(min_length=1, max_length=100)
    index: int = Field(ge=0, le=100)
    peak: str = "17:00–20:00"
    source: str = "Operator estimate"
    restrictions: str = ""
    rules: str = ""
    verified: Literal[False] = False
    verified_at: None = None


class Rule(Geometry):
    description: str = Field(min_length=2, max_length=250)
    enabled: bool = True
    kind: Literal[
        "no-parking",
        "designated",
        "two-wheeler only",
        "four-wheeler restriction",
        "one-way",
        "pedestrian",
        "closure",
        "festival",
        "loading",
    ]
    vehicles: list[Literal["car", "bike", "walk"]] = ["car", "bike"]

    @model_validator(mode="after")
    def validate_time(self):
        if date.fromisoformat(self.end) < date.fromisoformat(self.start):
            raise ValueError("End precedes start")
        if self.kind == "one-way" and self.geometry["type"] != "LineString":
            raise ValueError("One-way requires a directed line")
        return self

    start: str = Field("2020-01-01", pattern=r"^\d{4}-\d\d-\d\d$")
    end: str = Field("2099-12-31", pattern=r"^\d{4}-\d\d-\d\d$")
    hours: str = Field(
        "00:00-23:59", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$"
    )
    url: str = ""
    verified: Literal[False] = False
    verified_at: None = None


def save(u, t, p, i):
    admin(u)
    with db.write() as c:
        if i:
            require(
                c.execute(
                    t.update()
                    .where(t.c.id == i, t.c.mode == u.mode)
                    .values(data=p.model_dump())
                ).rowcount,
                "Record missing",
                404,
            )
            return i
        return c.execute(
            t.insert().values(data=p.model_dump(), mode=u.mode)
        ).inserted_primary_key[0]


@app.post("/api/admin/zones")
@app.patch("/api/admin/zones/{i}")
def zone(u: User, p: Zone, i: int = 0):
    return save(u, db.zones, p, i)


@app.post("/api/admin/rules")
@app.patch("/api/admin/rules/{i}")
def rule(u: User, p: Rule, i: int = 0):
    return save(u, db.rules, p, i)


class Settings(BaseModel):
    weights: dict[str, Annotated[int, Field(ge=0, le=100)]]
    thresholds: tuple[int, int, int]


@app.patch("/api/admin/algorithm-settings")
def settings(p: Settings, u: User):
    admin(u)
    a, b, d = p.thresholds
    require(
        0 < a < b < d <= 100
        and set(p.weights) == set(db.weights)
        and sum(p.weights.values()) > 0,
        "Invalid settings",
        422,
    )
    with db.write() as c:
        c.execute(
            db.settings.update()
            .where(db.settings.c.mode == u.mode)
            .values(data=p.model_dump())
        )
    return True


@app.post("/api/demo/reset")
def reset(u: User):
    require(u.mode == "demo" and not db.PROD)
    with db.write() as c:
        db.seed(c, True)
        for uid in c.scalars(db.demo_users()):
            sim.reset_user(uid)
    return True


@app.get("/api/simulation/preview")
def preview(u: User):
    return sim.run(sim.Config())


@app.post("/api/simulation/start")
def start(p: sim.Config, u: User):
    return sim.start(u.id, p)


@app.post("/api/simulation/playback")
def playback(p: sim.Playback, u: User):
    return sim.sync(u.id, p)


@app.post("/api/simulation/{action}")
def control(action: Literal["pause", "reset", "resume"], u: User):
    return sim.control(u.id, action)


@app.get("/api/simulation/metrics")
@app.get("/api/simulation/export")
def report(u: User):
    return sim.read(u.id)


@app.websocket("/ws/{topic}")
async def ws(socket: WebSocket, topic: Literal["parking", "navigation", "simulation"]):
    await socket.accept()
    last = -1
    try:
        while True:
            if last != version or topic == "simulation":
                last = version
                await socket.send_json(
                    dict(topic=topic, version=last, server_time=time.time())
                )
            try:
                await asyncio.wait_for(socket.receive_text(), timeout=0.5)
            except asyncio.TimeoutError:
                pass
    except Exception:
        return
