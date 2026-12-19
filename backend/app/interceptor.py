import asyncio, csv, time, math
from datetime import datetime, timezone, timedelta
from typing import Literal, Annotated
import httpx
from pydantic import BaseModel, Field
from collections import Counter
from . import db, routing as geo

Coord = tuple[
    Annotated[float, Field(ge=-90, le=90)], Annotated[float, Field(ge=-180, le=180)]
]


class Trip(BaseModel):
    origin: Coord
    destination: Coord
    vehicle: Literal["car", "bike"] = "car"
    profile: Literal[
        "Balanced", "Fastest", "Cheapest", "Less walking", "Avoid traffic", "Accessible"
    ] = "Balanced"
    temp: float = Field(32, ge=-30, le=60)
    rain: bool = False
    limit: int = Field(800, ge=50, le=5000)
    short: bool = False
    elderly: bool = False
    children: bool = False
    luggage: bool = False
    access: bool = False
    covered: bool = False
    event: bool = False
    baseline_search: float | None = Field(None, ge=0, le=120)
    baseline_walk: float | None = Field(None, ge=0, le=120)
    booking_code: str | None = Field(None, max_length=32)
    current_path: list[Coord] = Field(default_factory=list, max_length=5000)
    hour: int = Field(18, ge=0, le=23)
    day: int = Field(5, ge=0, le=6)
    mode: Literal["demo", "offline", "live"] = "demo"


def clock(q):
    return (
        datetime.now(timezone(timedelta(hours=5, minutes=30)))
        if q.mode == "live"
        else datetime(2027, 1, 4 + q.day, q.hour)
    )


def active(a, b, t):
    return a <= t <= b if a <= b else t >= a or t <= b


def valid_rules(rules, q, at=None):
    t = at or clock(q)
    return [
        r
        for r in rules
        if r["enabled"]
        and r["start"] <= str(t.date()) <= r["end"]
        and active(*r["hours"].split("-"), t.strftime("%H:%M"))
    ]


def permitted(h, rules, v):
    return not any(
        v in r["vehicles"]
        and (
            r["kind"] in ("closure", "loading", "festival", "pedestrian")
            or (
                v == "car"
                and r["kind"] in ("two-wheeler only", "four-wheeler restriction")
            )
            or (r["kind"] == "no-parking" and not h.get("participating"))
        )
        and geo.contains(r, h["entrance"])
        for r in rules
    )


def comfort(q):
    return min(
        q.limit,
        250 if q.rain else 350 if q.temp > 38 else 600 if q.temp >= 30 else 800,
        300 if q.short else 5000,
        400 if q.elderly or q.luggage else 5000,
        500 if q.children else 5000,
    )


def classify(index, thresholds):
    i = sum(index >= t for t in thresholds)
    return dict(
        severity=["Low", "Moderate", "High", "Severe"][i], search=[2, 5, 8, 12][i]
    )


with (db.ROOT / "data/occupancy_history.csv").open() as f:
    history = {
        (int(r["hub"]), int(r["weekday"]), int(r["hour"])): float(r["utilization"])
        for r in csv.DictReader(f)
    }


def forecast(h, q, eta, now=None):
    if not math.isfinite(eta) or eta < 0:
        raise ValueError("Invalid forecast horizon")
    t = (now or clock(q)) + timedelta(minutes=eta)
    cap = h[q.vehicle]
    used = h["occupied"]
    free = h["available"]
    pattern = (
        history.get((h.get("fixture", 0), t.weekday(), t.hour))
        if q.mode != "live"
        else None
    )
    base = (pattern if pattern is not None else used / max(1, cap)) * cap * 0.002
    # A 15-minute prior and 15 minutes of observed arrivals. Reserved check-ins are excluded.
    arrivals = (base + h.get("entry_rate", 0)) / 2 * (1 + 0.5 * q.event + 0.2 * q.rain)
    departures = (used * 0.0015 + h.get("exit_rate", 0)) / 2
    incoming = eta * arrivals
    leaving = min(used, eta * departures)
    closed = h["closed"] or not active(h["opens"], h["closes"], t.strftime("%H:%M"))
    expected = (
        0 if closed else max(0, min(cap - h["incoming"], free - incoming + leaving))
    )
    stale = max(0, time.time() - h["updated"])
    confidence = round(clamp(h["confidence"] - 0.4 * eta - min(50, stale / 300)))
    return dict(
        now=free,
        predicted=math.floor(expected + 1e-9),
        expected=round(expected, 4),
        confidence=confidence,
        incoming=round(incoming, 4),
        departures=round(leaving, 4),
        updated=h["updated"],
        closed=closed,
        explanation=(
            "Closed at the forecast time."
            if closed
            else f"{free} free − {incoming:.2f} unreserved arrivals + {leaving:.2f} departures, bounded and rounded down. "
            + (
                "Synthetic hourly prior."
                if pattern is not None
                else "Current utilisation prior."
            )
        ),
    )


def clamp(x):
    return max(0, min(100, round(x, 2)))


def penalties(h, q, walk, exposure, pred):
    cap = h[q.vehicle]
    free = min(h["available"], pred["predicted"])
    load = 100 * (cap - free)
    return dict(
        utilisation=40
        if load > 95 * cap
        else 18
        if load >= 85 * cap
        else 7
        if load >= 70 * cap
        else 0,
        inbound=round(min(15, 50 * h["incoming"] / cap), 2),
        queue=max(0, h["queue"] - 2) * 2,
        distance=round(max(0, walk - 500) / 60, 2),
        approach=round(min(10, exposure / 100), 2),
    )


def scoring(h, q, total, walk, exposure, pred, weights):
    if (
        set(weights) != set(db.weights)
        or not all(math.isfinite(x) and x >= 0 for x in weights.values())
        or not sum(weights.values())
    ):
        raise ValueError("Invalid weights")
    parts = dict(
        time=clamp(100 - 2.5 * total),
        availability=clamp(200 * pred["predicted"] / h[q.vehicle]),
        traffic=clamp(100 - exposure / 4),
        comfort=clamp(
            100
            - 70 * walk / comfort(q)
            - 10 * q.rain
            - 5 * (q.temp > 38)
            - 12 * (q.covered and not h["covered"])
            - 5 * (clock(q).hour >= 20 or clock(q).hour < 6)
        ),
        cost=clamp(100 - h["price"] * 2),
        reliability=clamp(pred["confidence"]),
    )
    penalty = round(sum(penalties(h, q, walk, exposure, pred).values()), 2)
    return (
        clamp(
            sum(parts[k] * w for k, w in weights.items()) / sum(weights.values())
            - penalty
        ),
        parts,
        penalty,
    )


def matching(zones, p):
    return sorted(
        (z for z in zones if geo.contains(z, p)),
        key=lambda z: (-z["index"], z.get("id", 0)),
    )


def eligible(h, q, z, rules):
    targets = z if isinstance(z, list) else ([z] if z else [])
    return (
        not h["closed"]
        and h[q.vehicle] > 0
        and (h["available"] > 0 or h.get("own", False))
        and (q.mode != "live" or h["verified"])
        and (h["accessible"] or not (q.access or q.profile == "Accessible"))
        and not any(
            geo.contains(area, h[k])
            for area in targets
            for k in ("entrance", "point", "exit")
        )
        and geo.dist(h["exit"], q.destination) <= comfort(q)
        and permitted(h, rules, q.vehicle)
    )


def score_option(h, q, d, w, settings, now):
    pred = forecast(h, q, d["seconds"] / 60, now)
    if pred["closed"] or (pred["predicted"] <= 0 and not h.get("own")):
        return None
    duration = d["seconds"] + 60 * h["queue"] + w["seconds"]
    walk = w["distance_m"]
    burden = d["weighted_exposure"]
    score, parts, penalty = scoring(
        h, q, duration / 60, walk, burden, pred, settings["weights"]
    )
    return dict(
        hub=h,
        drive=d,
        walk=w,
        forecast=pred,
        total=math.ceil(duration / 60),
        seconds=duration,
        score=score,
        parts=parts,
        penalty=penalty,
        penalties=penalties(h, q, walk, burden, pred),
        weights=settings["weights"],
        eta=(now + timedelta(seconds=duration)).strftime("%H:%M"),
        badges=[],
    )


def rank(options, q):
    ranks = {
        "Balanced": lambda o: -o["score"],
        "Cheapest": lambda o: o["hub"]["price"],
        "Less walking": lambda o: o["walk"]["distance_m"],
        "Fastest": lambda o: o["seconds"],
        "Avoid traffic": lambda o: o["drive"]["exposure"],
        "Accessible": lambda o: o["walk"]["distance_m"],
    }
    options.sort(
        key=lambda o: (
            -o["score"],
            o["seconds"],
            -o["forecast"]["predicted"],
            o["hub"]["id"],
        )
    )
    for label, key in [
        ("Best overall", "Balanced"),
        ("Fastest", "Fastest"),
        ("Cheapest", "Cheapest"),
        ("Less walking", "Less walking"),
        ("High availability", None),
    ]:
        if options:
            min(
                options,
                key=ranks[key] if key else lambda o: -o["forecast"]["predicted"],
            )["badges"].append(label)
    options.sort(key=ranks[q.profile])
    return options


def baseline(d, z, q):
    if not d:
        return
    search = (
        q.baseline_search if q.baseline_search is not None else z["search"] if z else 2
    )
    walk = q.baseline_walk if q.baseline_walk is not None else 2 if z else 1
    total = d["seconds"] + 60 * (search + walk)
    d.update(
        search=search,
        walk=walk,
        total=math.ceil(total / 60),
        total_seconds=total,
        assumption="Legal parking search and final walk are estimates, not a verified space.",
        search_source="override" if q.baseline_search is not None else "severity model",
    )


def compare_totals(options, direct):
    for o in options:
        o.update(
            saved=direct["total"] - o["total"] if direct else None,
            saved_seconds=direct["total_seconds"] - o["seconds"] if direct else None,
        )
    if not direct:
        return "parking" if options else "unavailable"
    if not options or direct["total_seconds"] < options[0]["seconds"]:
        return "direct"
    return "tie" if direct["total_seconds"] == options[0]["seconds"] else "parking"


async def compare(q, hubs, zones, rules, settings):
    start = time.perf_counter()
    now = clock(q)
    targets = matching(zones, q.destination)
    z = targets[0] if targets else None
    active_now = valid_rules(rules, q, now)
    candidates = sorted(
        [h for h in hubs if eligible(h, q, targets, [])],
        key=lambda h: (
            not h.get("own", False),
            geo.dist(h["exit"], q.destination),
            h["id"],
        ),
    )
    live = q.mode == "live"
    ban = geo.blocked(active_now, q.vehicle)
    client = httpx.AsyncClient(timeout=3.5) if live else None
    rejected = Counter()

    async def drive(p):
        return await geo.route(
            client,
            q.origin,
            p,
            False,
            zones,
            ban,
            live,
            rules=active_now,
            vehicle=q.vehicle,
        )

    async def candidate(h):
        d = await drive(h["entrance"])
        if live and d and d["estimated"]:
            rejected["routing_unavailable"] += 1
            return
        if not d:
            rejected["no_drive"] += 1
            return
        arrival = now + timedelta(seconds=d["seconds"])
        at_gate = valid_rules(rules, q, arrival)
        if not permitted(h, at_gate, q.vehicle) or geo.prohibited(
            d["points"], at_gate, q.vehicle
        ):
            rejected["restricted"] += 1
            return
        if not active(h["opens"], h["closes"], arrival.strftime("%H:%M")):
            rejected["closed"] += 1
            return
        at_walk = valid_rules(rules, q, arrival + timedelta(minutes=h["queue"]))
        w = await geo.route(
            client,
            h["exit"],
            q.destination,
            True,
            None,
            geo.blocked(at_walk, "walk"),
            live,
            q.access or q.profile == "Accessible",
            rules=at_walk,
        )
        if not w:
            rejected["no_walk"] += 1
            return
        if live and (w["estimated"] or d["estimated"]):
            rejected["routing_unavailable"] += 1
            return
        if w["distance_m"] > comfort(q):
            rejected["walk_limit"] += 1
            return
        option = score_option(h, q, d, w, settings, now)
        if option is None:
            rejected["forecast"] += 1
        return option

    options = []
    direct_task = None
    try:
        if live:
            candidates = await geo.matrix(client, q.origin, candidates)
            candidates.sort(key=lambda h: not h.get("own", False))
        # Bound provider fanout and continue if a shortlist fails hard filters.
        size = 4 if live else max(1, len(candidates))
        direct_task = asyncio.create_task(drive(q.destination))
        for i in range(0, len(candidates), size):
            try:
                budget = max(0, 18 - (time.perf_counter() - start)) if live else None
                async with asyncio.timeout(budget):
                    batch = await asyncio.gather(
                        *(candidate(h) for h in candidates[i : i + size])
                    )
            except TimeoutError:
                rejected["deadline"] = len(candidates) - i
                break
            options.extend(o for o in batch if o)
            if live and (len(options) >= 3 or i + size >= 12):
                rejected["not_routed"] = max(0, len(candidates) - i - size)
                break
        direct = await direct_task
    finally:
        if direct_task and not direct_task.done():
            direct_task.cancel()
            await asyncio.gather(direct_task, return_exceptions=True)
        if client:
            await client.aclose()
    if direct and geo.prohibited(
        direct["points"],
        valid_rules(rules, q, now + timedelta(seconds=direct["seconds"])),
        q.vehicle,
    ):
        direct = None
    baseline(direct, z, q)
    held = next((o for o in options if o["hub"].get("own")), None)
    rank(options, q)
    winner = compare_totals(
        options, None if live and direct and direct["estimated"] else direct
    )
    return dict(
        zone=z,
        zone_ids=[a["id"] for a in targets],
        direct=direct,
        options=options,
        limit=comfort(q),
        faster=winner,
        rejected=dict(rejected),
        held_route=held,
        path_blocked=geo.prohibited(q.current_path, active_now, q.vehicle),
        degraded=bool(
            live
            and (
                not direct
                or direct["estimated"]
                or rejected["routing_unavailable"]
                or rejected["deadline"]
                or rejected["no_drive"]
                or rejected["no_walk"]
            )
        ),
        ms=round(1000 * (time.perf_counter() - start), 2),
    )
