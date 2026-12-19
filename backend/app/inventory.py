import secrets, time, math
from collections import Counter
from fastapi import HTTPException
from sqlalchemy import select, func
from . import db
from .interceptor import classify, active, clock, Trip, valid_rules, permitted
from datetime import timedelta
from .routing import contains as geo_contains

B = db.bookings
H = db.hubs
O = db.occupancy
hist = db.meta.tables["parking_occupancy_history"]


def require(ok, msg="Access denied", code=403):
    if not ok:
        raise HTTPException(code, msg)


def expire(c):
    return c.execute(
        B.update()
        .where(B.c.status.in_(["held", "reserved"]), B.c.expires <= time.time())
        .values(status="expired")
    ).rowcount


def snapshot(c, mode, v, only=None, include_rates=False):
    limit = B.c.hub == only if only is not None else True
    counts = Counter(
        (r.hub, r.status)
        for r in c.execute(
            select(B.c.hub, B.c.status).where(
                limit,
                B.c.vehicle == v,
                B.c.status.in_(["held", "reserved"]),
                B.c.expires > time.time(),
            )
        )
    )
    rates = Counter()
    if only is None or include_rates:
        for r in c.execute(
            select(hist).where(
                hist.c.created > time.time() - 900,
                hist.c.hub == only if only is not None else True,
            )
        ):
            if r.data.get("vehicle") != v:
                continue
            delta = r.data.get("delta", 0)
            if delta and not (delta > 0 and r.data.get("booked")):
                rates[r.hub, 1 if delta > 0 else -1] += abs(delta)
    rows = []
    for h in c.execute(
        select(H, O.c.car, O.c.bike)
        .join(O)
        .where(H.c.mode == mode, H.c.id == only if only is not None else True)
        .order_by(H.c.id)
    ):
        held = counts[h.id, "held"]
        reserved = counts[h.id, "reserved"]
        used = getattr(h, v)
        rows.append(
            {
                **h.data,
                "id": h.id,
                "fixture": h.data.get("id", 0),
                "owner": h.owner,
                "occupied": used,
                "used": h.car,
                "bikes": h.bike,
                "held": held,
                "reserved": reserved,
                "incoming": held + reserved,
                "available": 0
                if h.data["closed"]
                else max(0, h.data[v] - used - held - reserved),
                "updated": h.updated,
                "entry_rate": rates[h.id, 1] / 15,
                "exit_rate": rates[h.id, -1] / 15,
            }
        )
    return rows


def city(c, mode, v):
    config = c.scalar(select(db.settings.c.data).where(db.settings.c.mode == mode))
    zones = db.indexed(c, db.zones, mode)
    for z in zones:
        z.update(classify(z["index"], config["thresholds"]))
    return dict(
        hubs=snapshot(c, mode, v),
        zones=zones,
        rules=db.indexed(c, db.rules, mode),
        settings=config,
    )


def hub(c, user, i, v, include_rates=False):
    row = next(
        (h for h in snapshot(c, user.mode, v, i, include_rates) if h["id"] == i), None
    )
    require(row, "Parking facility not found", 404)
    return row


def manage(u, h):
    require(
        u.role == "admin"
        or (u.role == "operator" and (u.mode == "demo" or h["owner"] == u.id))
    )


def adjust(c, h, v, count, booked=False):
    active = c.scalar(
        select(func.count())
        .select_from(B)
        .where(B.c.hub == h["id"], B.c.vehicle == v, B.c.status == "parked")
    )
    require(
        active <= count <= h[v] - h["incoming"],
        "Count conflicts with capacity or current bookings",
        409,
    )
    c.execute(O.update().where(O.c.hub == h["id"]).values(**{v: count}))
    c.execute(H.update().where(H.c.id == h["id"]).values(updated=time.time()))
    c.execute(
        hist.insert().values(
            hub=h["id"],
            data=dict(
                vehicle=v, count=count, delta=count - h["occupied"], booked=booked
            ),
        )
    )


def create(c, u, p, reserve):
    expire(c)
    h = hub(c, u, p.hub, p.vehicle)
    require(
        h["available"] > 0 and (u.mode == "demo" or h["verified"]),
        "No spaces available",
        409,
    )
    q = Trip(
        origin=h["point"],
        destination=h["point"],
        mode=u.mode,
        vehicle=p.vehicle,
        hour=p.hour,
        day=p.day,
    )
    arrival = clock(q) + timedelta(minutes=p.eta)
    require(
        active(h["opens"], h["closes"], arrival.strftime("%H:%M"))
        and permitted(
            h, valid_rules(db.indexed(c, db.rules, u.mode), q, arrival), p.vehicle
        ),
        "Entrance closed or restricted at arrival",
        409,
    )
    if p.replace_code:
        old = get(c, u, p.replace_code)
        require(old["uid"] == u.id and old["vehicle"] == p.vehicle)
        require(
            old["status"] in ("held", "reserved", "expired", "cancelled"),
            "Booking cannot be replaced",
            409,
        )
        if old["status"] in ("held", "reserved"):
            c.execute(B.update().where(B.c.id == old["id"]).values(status="cancelled"))
    require(
        not c.scalar(
            select(B.c.id).where(
                B.c.uid == u.id,
                B.c.hub.in_(select(H.c.id).where(H.c.mode == u.mode)),
                B.c.vehicle == p.vehicle,
                B.c.status.in_(["held", "reserved", "parked"]),
            )
        ),
        "This vehicle already has a booking. Use an atomic replacement.",
        409,
    )
    code = secrets.token_hex(6).upper()
    i = c.execute(
        B.insert().values(
            code=code,
            uid=u.id,
            hub=h["id"],
            vehicle=p.vehicle,
            price=h["price"],
            expires=time.time() + 60 * max(15, p.eta + 5),
            status="reserved" if reserve else "held",
            data=dict(name=h["name"], area=h["area"]),
        )
    ).inserted_primary_key[0]
    for name in (
        ["navigation_sessions", "navigation_holds"]
        if not reserve
        else ["navigation_sessions"]
    ):
        c.execute(db.meta.tables[name].insert().values(booking=i))
    return get(c, u, code)


def get(c, u, code):
    r = c.execute(select(B).where(B.c.code == code)).mappings().first()
    require(r, "Unknown booking code", 404)
    h = hub(c, u, r.hub, r.vehicle)
    if r.uid != u.id:
        manage(u, h)
    return dict(r)


def change(c, u, code, action):
    expire(c)
    r = get(c, u, code)
    h = hub(c, u, r["hub"], r["vehicle"])
    if u.mode == "live" and action != "cancel":
        manage(u, h)
    status = r["status"]
    now = time.time()
    if action == "check-out":
        require(status == "parked", "Check in first", 409)
        attrs = dict(status="ended", ended=now)
    else:
        require(
            status in ("held", "reserved") and now < r["expires"],
            "Booking is no longer active",
            409,
        )
        if action == "cancel":
            attrs = dict(status="cancelled")
        else:
            require(not h["closed"], "Facility closed. Please reroute.", 409)
            attrs = dict(status="parked", arrival=now)
    c.execute(B.update().where(B.c.id == r["id"]).values(**attrs))
    if action != "cancel":
        fresh = hub(c, u, h["id"], r["vehicle"])
        adjust(
            c,
            fresh,
            r["vehicle"],
            fresh["occupied"] + (1 if action == "check-in" else -1),
            booked=True,
        )
    if action == "check-in":
        c.execute(db.meta.tables["parking_sessions"].insert().values(booking=r["id"]))
        peripheral = not any(
            geo_contains(z, h["point"]) for z in db.indexed(c, db.zones, u.mode)
        )
        reasons = {
            "participating": 5 if h.get("participating") else 0,
            "peripheral": 10 if peripheral else 0,
        }
        c.execute(
            db.rewards.insert().values(
                booking=r["id"],
                uid=r["uid"],
                points=sum(reasons.values()),
                data=reasons,
            )
        )
    return get(c, u, code)


def dashboard(c, u, v):
    data = city(c, u.mode, v)
    data["places"] = db.fixture("destinations.json")
    if u.role == "operator" and u.mode == "live":
        data["hubs"] = [h for h in data["hubs"] if h["owner"] == u.id]
    ids = [h["id"] for h in data["hubs"]]
    rows = c.execute(
        select(B, db.rewards.c.data.label("credit"))
        .outerjoin(db.rewards, db.rewards.c.booking == B.c.id)
        .where(B.c.hub.in_(ids), B.c.vehicle == v)
        .order_by(B.c.id.desc())
        .limit(500)
    ).mappings()
    data["bookings"] = [
        {
            **dict(r),
            "charge": math.ceil(((r.ended or time.time()) - r.arrival) / 3600) * r.price
            if r.arrival
            else 0,
        }
        for r in rows
    ]
    return data
