import os, json, time, contextlib, threading, hashlib, secrets
from pathlib import Path
from sqlalchemy import (
    create_engine,
    Column as C,
    Integer as I,
    String as S,
    Float as F,
    JSON,
    Table,
    MetaData,
    ForeignKey as FK,
    CheckConstraint,
    event,
    text,
    select,
)
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
PROD = os.getenv("APP_ENV", "local") != "local"
URL = os.getenv("DATABASE_URL", f"sqlite:///{ROOT}/parkflow.db")
if URL.startswith(("postgres://", "postgresql://")):
    URL = "postgresql+psycopg://" + URL.split("://", 1)[1]
engine = create_engine(
    URL,
    **(
        {"connect_args": {"check_same_thread": False, "timeout": 15}}
        if URL.startswith("sqlite")
        else {"pool_pre_ping": True}
    ),
)
if URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def pragma(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")


meta = MetaData()


def table(name, *cols):
    return Table(
        name,
        meta,
        C("id", I, primary_key=True),
        *cols,
        C("created", F, default=time.time),
        C("updated", F, default=time.time, onupdate=time.time),
    )


def ref(key, target):
    return C(key, I, FK(target + ".id", ondelete="CASCADE"), index=True)


def payload():
    return C("data", JSON, default=dict)


users = table("users", C("email", S, unique=True), C("password", S), C("role", S))
tokens = table(
    "auth_sessions", ref("uid", "users"), C("digest", S, unique=True), C("expires", F)
)
hubs = table(
    "parking_hubs",
    ref("owner", "users"),
    C("mode", S, index=True),
    C("lat", F),
    C("lng", F),
    payload(),
)
capacity = table(
    "parking_capacity",
    ref("hub", "parking_hubs"),
    C("car", I),
    C("bike", I),
    CheckConstraint("car>=0 AND bike>=0"),
)
occupancy = table(
    "parking_occupancy",
    ref("hub", "parking_hubs"),
    C("car", I),
    C("bike", I),
    CheckConstraint("car>=0 AND bike>=0"),
)
zones = table("congestion_zones", C("mode", S), payload())
rules = table("traffic_rules", C("mode", S), payload())
settings = table("settings", C("mode", S, unique=True), payload())
bookings = table(
    "parking_reservations",
    ref("uid", "users"),
    ref("hub", "parking_hubs"),
    C("code", S, unique=True),
    C("vehicle", S),
    C("status", S, index=True),
    C("expires", F, index=True),
    C("arrival", F),
    C("ended", F),
    C("price", I),
    payload(),
)
rewards = table(
    "reward_transactions",
    ref("uid", "users"),
    C("booking", I, FK("parking_reservations.id", ondelete="CASCADE"), unique=True),
    C("points", I),
    payload(),
)
runs = table("simulation_runs", ref("uid", "users"), payload())
metrics = table("simulation_metrics", ref("run", "simulation_runs"), payload())
for name in ["parking_occupancy_history", "traffic_snapshots", "parking_predictions"]:
    table(name, ref("hub", "parking_hubs"), payload())
for name in [
    "vehicles",
    "operator_accounts",
    "user_preferences",
    "recommendations",
    "audit_logs",
]:
    table(name, ref("uid", "users"), payload())
for name in ["navigation_holds", "parking_sessions", "navigation_sessions"]:
    table(name, ref("booking", "parking_reservations"), payload())
for name in ["weather_snapshots", "route_cache"]:
    table(name, C("key", S, index=True), payload())


def fixture(file):
    return json.loads((ROOT / "data" / file).read_text(encoding="utf8"))


lock = threading.RLock()


@contextlib.contextmanager
def write():
    with lock, engine.begin() as c:
        if URL.startswith("sqlite"):
            c.exec_driver_sql("BEGIN IMMEDIATE")
        else:
            c.execute(text("SELECT pg_advisory_xact_lock(272027)"))
        yield c


def password(value, salt=None):
    salt = salt or secrets.token_hex(16)
    return (
        salt
        + ":"
        + hashlib.scrypt(value.encode(), salt=salt.encode(), n=16384, r=8, p=1).hex()
    )


def addhub(c, d, owner, mode):
    d = d.copy()
    used = d.pop("used", 0)
    bikes = d.pop("bikes", 0)
    lat, lng = d["point"]
    hid = c.execute(
        hubs.insert().values(data=d, mode=mode, owner=owner, lat=lat, lng=lng)
    ).inserted_primary_key[0]
    c.execute(capacity.insert().values(hub=hid, car=d["car"], bike=d["bike"]))
    c.execute(occupancy.insert().values(hub=hid, car=used, bike=bikes))
    return hid


weights = dict(
    time=30, availability=20, traffic=15, comfort=15, cost=10, reliability=10
)


def demo_users():
    return select(users.c.id).where(
        users.c.email.in_(
            ["driver@demo.local", "operator@demo.local", "admin@demo.local"]
        )
    )


def seed(c, reset=False):
    for mode in ["live"] if PROD else ["demo", "live"]:
        if not c.scalar(select(settings.c.id).where(settings.c.mode == mode)):
            c.execute(
                settings.insert().values(
                    mode=mode, data=dict(weights=weights, thresholds=[30, 55, 80])
                )
            )
    if PROD:
        return
    for role in ["driver", "operator", "admin"]:
        if not c.scalar(
            select(users.c.id).where(users.c.email == role + "@demo.local")
        ):
            c.execute(
                users.insert().values(
                    email=role + "@demo.local",
                    role=role,
                    password=password(secrets.token_urlsafe()),
                )
            )
    owner = c.scalar(select(users.c.id).where(users.c.email == "operator@demo.local"))
    if reset:
        for t in (hubs, zones, rules):
            c.execute(t.delete().where(t.c.mode == "demo"))
        c.execute(
            settings.update()
            .where(settings.c.mode == "demo")
            .values(data=dict(weights=weights, thresholds=[30, 55, 80]))
        )
        c.execute(runs.delete().where(runs.c.uid.in_(demo_users())))
    if not c.scalar(select(hubs.c.id).where(hubs.c.mode == "demo")):
        for h in fixture("parking_hubs.json"):
            addhub(c, h, owner, "demo")
        for z in fixture("congestion_zones.geojson")["features"]:
            c.execute(
                zones.insert().values(
                    mode="demo", data={**z["properties"], "geometry": z["geometry"]}
                )
            )
        for r in fixture("traffic_rules.json"):
            c.execute(rules.insert().values(mode="demo", data=r))


def init():
    with write() as c:
        seed(c)


def indexed(c, t, mode):
    return [
        {**r.data, "id": r.id}
        for r in c.execute(select(t).where(t.c.mode == mode).order_by(t.c.id))
    ]
