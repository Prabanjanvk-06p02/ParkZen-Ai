import hashlib, heapq, math, json, os, time
from functools import lru_cache
from collections import defaultdict
from itertools import pairwise
from shapely.geometry import shape, LineString, Point
from shapely import get_parts, get_coordinates
import asyncio
import httpx
from .db import fixture


def dist(a, b):
    y, x = map(math.radians, a)
    v, u = map(math.radians, b)
    return 12742000 * math.asin(
        min(
            1,
            math.sqrt(
                max(
                    0,
                    math.sin((y - v) / 2) ** 2
                    + math.cos(y) * math.cos(v) * math.sin((x - u) / 2) ** 2,
                )
            ),
        )
    )


graph = defaultdict(list)
streets = fixture("demo_road_network.geojson")["features"]
for street in streets:
    pts = [tuple(p[::-1]) for p in street["geometry"]["coordinates"]]
    for a, b in pairwise(pts):
        for s, t in ((a, b), (b, a)):
            graph[s].append((t, dist(s, t), street["properties"]["main"]))


@lru_cache(4096)
def nearest(p):
    return p if p in graph else min(graph, key=lambda n: dist(p, n))


@lru_cache(512)
def geometry(raw):
    g = shape(json.loads(raw))
    return g, g.bounds


def contains(z, p):
    g, _ = geometry(json.dumps(z["geometry"]))
    return g.covers(Point(p[1], p[0]))


def regions(zones):
    if not zones:
        return ()
    items = zones if isinstance(zones, list) else [zones]
    return tuple(
        sorted(((z["index"], json.dumps(z["geometry"])) for z in items), reverse=True)
    )


@lru_cache(65536)
def segment(a, b, areas):
    """Physical and index-weighted metres. Clip each traversal independently."""
    if not areas or a == b:
        return 0.0, 0.0
    left = None
    inside = weighted = 0.0
    for index, raw in areas:
        g, (west, south, east, north) = geometry(raw)
        if (
            max(a[1], b[1]) < west
            or min(a[1], b[1]) > east
            or max(a[0], b[0]) < south
            or min(a[0], b[0]) > north
        ):
            continue
        if left is None:
            left = line(a, b)
        if not left.intersects(g):
            continue
        for part in get_parts(left.intersection(g)):
            if part.geom_type != "LineString":
                continue
            length = sum(
                dist(p[::-1], q[::-1]) for p, q in pairwise(get_coordinates(part))
            )
            inside += length
            weighted += length * index / 100
        left = left.difference(g)
        if left.is_empty:
            break
    return inside, weighted


def exposure(pts, areas):
    lengths = [segment(tuple(a), tuple(b), areas) for a, b in pairwise(pts)]
    return tuple(sum(v[i] for v in lengths) for i in (0, 1))


def prohibited(pts, rules, vehicle):
    for r in rules:
        if vehicle not in r["vehicles"]:
            continue
        kind = r["kind"]
        if kind != "closure" and (
            vehicle == "walk"
            or kind
            not in (
                "festival",
                "one-way",
                "pedestrian",
                "two-wheeler only",
                "four-wheeler restriction",
            )
        ):
            continue
        if (
            kind in ("two-wheeler only", "four-wheeler restriction")
            and vehicle != "car"
        ):
            continue
        g, _ = geometry(json.dumps(r["geometry"]))
        for a, b in pairwise(pts):
            if not g.intersects(line(a, b)):
                continue
            if kind != "one-way":
                return True
            if g.geom_type == "LineString":
                x, y = g.coords[0]
                u, v = g.coords[-1]
                if (b[1] - a[1]) * (u - x) + (b[0] - a[0]) * (v - y) < 0:
                    return True
    return False


def line(a, b):
    return LineString([a[::-1], b[::-1]])


@lru_cache(256)
def affected(raw):
    g = shape(json.loads(raw))
    l, d, r, u = g.bounds
    return frozenset(
        (a, b)
        for a in graph
        if l - 0.002 <= a[1] <= r + 0.002 and d - 0.002 <= a[0] <= u + 0.002
        for b, *_ in graph[a]
        if g.intersects(line(a, b))
    )


def edges(item):
    return affected(json.dumps(item["geometry"]))


def blocked(rules, vehicle):
    result = set()
    for rule in rules:
        if vehicle not in rule["vehicles"]:
            continue
        k = rule["kind"]
        if (
            k
            in (
                "closure",
                "festival",
                "pedestrian",
                "two-wheeler only",
                "four-wheeler restriction",
            )
            and (vehicle != "walk" or k == "closure")
            and (
                k not in ("two-wheeler only", "four-wheeler restriction")
                or vehicle == "car"
            )
        ):
            result.update(edges(rule))
        if k == "one-way" and vehicle != "walk":
            coords = rule["geometry"]["coordinates"]
            if rule["geometry"]["type"] == "LineString":
                dx, dy = [x - y for x, y in zip(coords[-1], coords[0])]
                result.update(
                    (a, b)
                    for a, b in edges(rule)
                    if (b[0] - a[0]) * dy + (b[1] - a[1]) * dx < 0
                )
    return frozenset(result)


NETWORK = "nagpur-grid-2"


def fringe(p):
    return (round((p[0] - 21) * 111200 / 90), round((p[1] - 79) * 103850 / 90))


def gridpoint(i, j):
    return (21 + i * 90 / 111200, 79 + j * 90 / 103850)


heuristic = lru_cache(32768)(dist)


@lru_cache(4096)
def path(a, b, areas, ban, extended=False, restrictions="[]", vehicle="car"):
    if a == b:
        return (a,)
    rules = json.loads(restrictions)
    start, end = (gridpoint(*fringe(x)) if extended else nearest(x) for x in (a, b))
    if prohibited([a, start], rules, vehicle) or prohibited([end, b], rules, vehicle):
        return ()
    prev = {}
    cost = {start: 0}
    q = [(0, 0, start)]
    while q and len(cost) < 16000:
        _, value, p = heapq.heappop(q)
        if value > cost[p]:
            continue
        if p == end:
            route = [end]
            while route[-1] != start:
                route.append(prev[route[-1]])
            result = [a]
            for n in [*reversed(route), b]:
                if result[-1] != n:
                    result.append(n)
            return tuple(result)
        if extended:
            i, j = fringe(p)
            nodes = [
                gridpoint(i + di, j + dj)
                for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1))
            ]
            neighbours = ((n, dist(p, n), False) for n in nodes)
        else:
            neighbours = graph[p]
        for n, length, _ in neighbours:
            if (p, n) in ban or (
                extended and rules and prohibited([p, n], rules, vehicle)
            ):
                continue
            weight = segment(p, n, areas)[1] if areas else 0
            g = value + length + weight * 100 / 24
            if g < cost.get(n, math.inf):
                prev[n] = p
                cost[n] = g
                heapq.heappush(q, (g + heuristic(n, end), g, n))
    return ()


def local(a, b, walk=False, zone=None, ban=frozenset(), rules=(), vehicle="car"):
    a, b = tuple(a), tuple(b)
    areas = regions(zone) if not walk else ()
    outside = any(dist(nearest(x), x) > 180 for x in [a, b])
    vehicle = "walk" if walk else vehicle
    if outside and not walk:
        # A city-scale driving connector is an estimate, never a pedestrian path.
        variants = [
            tuple(dict.fromkeys([a, c, b])) for c in [(a[0], b[1]), (b[0], a[1])]
        ]
        pts = next(
            (
                v
                for v in variants
                if not prohibited(v, rules, vehicle)
                and not any(
                    line(s, t).intersects(line(u, w))
                    for s, t in pairwise(v)
                    for u, w in ban
                )
            ),
            (),
        )
    else:
        pts = path(
            a, b, areas, ban, outside, json.dumps(rules, sort_keys=True), vehicle
        )
    if not pts or prohibited(pts, rules, vehicle):
        return None
    length = sum(dist(s, t) for s, t in pairwise(pts))
    inside, burden = exposure(pts, areas)
    seconds = 60 * (length + burden * 100 / 24) / (76 if walk else 190)
    return dict(
        points=pts,
        meters=math.ceil(length),
        distance_m=length,
        seconds=seconds,
        minutes=math.ceil(seconds / 60),
        exposure=round(inside, 3),
        weighted_exposure=round(burden, 3),
        source=("Neighbourhood grid" if walk else "Schematic estimate")
        if outside
        else "Local schematic",
        estimated=True,
        steps=[],
    )


token = os.getenv("MAPBOX_TOKEN")
cache = {}
redis = None
if os.getenv("REDIS_URL"):
    import redis.asyncio as client

    redis = client.from_url(
        os.environ["REDIS_URL"], socket_timeout=0.25, socket_connect_timeout=0.25
    )


async def cached(k):
    if redis:
        try:
            value = await redis.get(k)
            if value:
                return json.loads(value)
        except Exception:
            pass
    if k in cache and cache[k]["updated"] > time.time() - 1800:
        return cache[k]


async def save(k, r):
    if len(cache) > 1024:
        cache.pop(next(iter(cache)))
    cache[k] = r
    if redis:
        try:
            await redis.setex(k, 1800, json.dumps(r))
        except Exception:
            pass


def fmt(p):
    return str(p[1]) + "," + str(p[0])


async def matrix(client, a, hubs):
    if not token or len(hubs) < 2:
        return hubs
    batch = hubs[:9]
    coords = ";".join(map(fmt, [a] + [h["entrance"] for h in batch]))
    try:
        data = (
            (
                await asyncio.wait_for(
                    client.get(
                        "https://api.mapbox.com/directions-matrix/v1/mapbox/driving-traffic/"
                        + coords,
                        params={"sources": 0, "access_token": token},
                    ),
                    3.5,
                )
            )
            .raise_for_status()
            .json()
        )
        row = data["durations"][0][1:]
        if len(row) != len(batch) or any(
            v is not None and (not math.isfinite(v) or v < 0) for v in row
        ):
            return hubs
        return [
            h
            for _, h in sorted(
                zip(data["durations"][0][1:], batch),
                key=lambda x: x[0] if x[0] is not None else math.inf,
            )
        ] + hubs[9:]
    except Exception:
        return hubs


def decoded(r, name, a, b, zone, walk):
    pts = [(float(y), float(x)) for x, y in r["geometry"]["coordinates"]]
    length = float(r["distance"])
    seconds = float(r["duration"])
    if len(pts) < 2 or not all(-90 <= y <= 90 and -180 <= x <= 180 for y, x in pts):
        raise ValueError("Invalid shape")
    if not (
        math.isfinite(length)
        and math.isfinite(seconds)
        and length >= 0
        and seconds >= 0
    ):
        raise ValueError("Invalid route costs")
    gaps = [dist(a, pts[0]), dist(b, pts[-1])]
    if max(gaps) > (35 if walk else 100):
        raise ValueError("Excessive snap")
    if length + 2 < sum(dist(p, q) for p, q in pairwise(pts)) * 0.99 or (
        length > 0 and seconds == 0
    ):
        raise ValueError("Impossible cost")
    # Charge provider snap gaps explicitly instead of losing the last metres.
    length += sum(gaps)
    seconds += 60 * sum(gaps) / (76 if walk else 190)
    pts = [tuple(a), *pts, tuple(b)]
    pts = [p for i, p in enumerate(pts) if not i or p != pts[i - 1]]
    inside, burden = exposure(pts, regions(zone) if not walk else ())
    return dict(
        source=name,
        points=pts,
        meters=math.ceil(length),
        distance_m=length,
        exposure=round(inside, 3),
        weighted_exposure=round(burden, 3),
        seconds=seconds,
        minutes=math.ceil(seconds / 60),
        estimated=False,
        snap_m=sum(gaps),
        steps=[
            step["maneuver"].get("instruction")
            or (step["maneuver"]["type"] + " " + step.get("name", ""))
            for leg in r.get("legs", [])
            for step in leg.get("steps", [])
        ],
    )


async def route(
    client,
    a,
    b,
    walk,
    zone,
    ban,
    live=False,
    access=False,
    version="1",
    rules=(),
    vehicle="car",
):
    foot = os.getenv("OSRM_FOOT_URL", "").rstrip("/")
    key = hashlib.sha256(
        json.dumps(
            [
                NETWORK,
                a,
                b,
                walk,
                live,
                access,
                version,
                bool(token),
                foot,
                sorted(ban),
                rules,
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()
    if walk and (hit := await cached(key)):
        if isinstance(hit, dict) and all(
            k in hit
            for k in (
                "points",
                "distance_m",
                "seconds",
                "meters",
                "minutes",
                "source",
                "estimated",
            )
        ):
            try:
                pts = hit["points"]
                if (
                    tuple(pts[0]) == tuple(a)
                    and tuple(pts[-1]) == tuple(b)
                    and all(
                        math.isfinite(hit[k]) and hit[k] >= 0
                        for k in ("distance_m", "seconds", "meters", "minutes")
                    )
                    and all(-90 <= lat <= 90 and -180 <= lon <= 180 for lat, lon in pts)
                    and (not live or hit["estimated"] is False)
                    and not prohibited(pts, rules, "walk")
                ):
                    return {**hit, "cached": True}
            except (ValueError, TypeError, LookupError):
                pass
    result = None
    if live:
        providers = []
        if token:
            providers.append(
                (
                    "Mapbox",
                    "https://api.mapbox.com/directions/v5/mapbox/"
                    + ("walking" if walk else "driving-traffic"),
                    {"access_token": token},
                )
            )
        if walk and foot:
            providers.append(("OSRM foot", foot, {}))
        if not walk:
            providers.append(
                ("OSRM", "https://router.project-osrm.org/route/v1/driving", {})
            )
        for name, url, params in providers:
            try:
                rsp = await asyncio.wait_for(
                    client.get(
                        url + "/" + fmt(a) + ";" + fmt(b),
                        params={
                            **params,
                            "geometries": "geojson",
                            "overview": "full",
                            "steps": "true",
                        },
                    ),
                    3.5,
                )
                data = rsp.json()
                if data.get("code") in ("NoRoute", "NoSegment"):
                    return None
                rsp.raise_for_status()
                if data.get("code") != "Ok":
                    continue
                result = decoded(data["routes"][0], name, a, b, zone, walk)
                break
            except (
                httpx.HTTPError,
                TimeoutError,
                LookupError,
                ValueError,
                TypeError,
                AttributeError,
                OverflowError,
            ):
                continue
    if result is None:
        result = local(a, b, walk, zone, ban, rules, vehicle)
    if result:
        if prohibited(result["points"], rules, "walk" if walk else vehicle):
            return None
        result.update(updated=time.time(), cached=False)
        if walk and (not live or not result["estimated"]):
            await save(key, result)
    return result


async def weather():
    key = "weather:nagpur"
    if (
        isinstance(v := await cached(key), dict)
        and isinstance(v.get("temp"), (int, float))
        and -30 <= v["temp"] <= 60
        and isinstance(v.get("rain"), bool)
    ):
        return v
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            r = (
                await c.get(
                    "https://api.open-meteo.com/v1/forecast?latitude=21.1458&longitude=79.0882&current=temperature_2m,rain"
                )
            ).json()["current"]
            if not -30 <= r["temperature_2m"] <= 60 or not 0 <= r["rain"] < 1000:
                raise ValueError("Invalid weather")
            v = dict(
                temp=r["temperature_2m"],
                rain=r["rain"] >= 5,
                source="Open-Meteo",
                updated=time.time(),
            )
            await save(key, v)
            return v
    except Exception:
        return dict(temp=32, rain=False, source="Estimated fallback")
