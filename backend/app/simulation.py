"""Discrete event model. All times are minutes. Rendering samples immutable traces."""

from collections import defaultdict
from functools import lru_cache
from itertools import pairwise
import heapq, random, time, math
from pydantic import BaseModel, Field
from typing import Literal
from . import db, routing as geo
from .interceptor import comfort, Trip


class Config(BaseModel):
    n: Literal[10, 50, 100, 250, 500] = 100
    seed: int = Field(2027, ge=0, le=99999999)
    traffic: float = Field(1, ge=0.2, le=3)
    capacity: float = Field(1, ge=0.1, le=3)
    temp: int = Field(32, ge=0, le=52)
    rain: bool = False
    road: bool = False
    closure: bool = False
    facility: int = Field(0, ge=0, le=8)
    simultaneous: bool = True
    bikes: bool = False
    fuel: float = Field(0.08, gt=0, le=1)
    co2: float = Field(2.31, gt=0, le=8)
    idle: float = Field(0.7, ge=0, le=5)
    speed: Literal[1, 2, 5, 10] = 2


area = db.fixture("congestion_zones.geojson")["features"][0]
zone = {**area["properties"], "geometry": area["geometry"]}
dest = tuple(db.fixture("destinations.json")[0]["point"])
lots = db.fixture("parking_hubs.json")[:9]
areas = geo.regions(zone)
central = {
    j
    for j, h in enumerate(lots)
    if any(geo.contains(zone, h[k]) for k in ("entrance", "point", "exit"))
}
origins = [p for p in geo.graph if 1050 < geo.dist(p, dest) < 1380]


@lru_cache(12000)
def road(a, b, ban):
    return geo.local(a, b, False, zone, ban)


@lru_cache(32768)
def edge(a, b):
    length = geo.dist(a, b)
    inside = geo.segment(a, b, areas)[0]
    fraction = 0
    if inside:
        line = geo.line(a, b)
        clipped = line.intersection(geo.geometry(areas[0][1])[0])
        fraction = min(
            line.project(geo.Point(p), normalized=True)
            for p in geo.get_coordinates(clipped)
        )
    return length, inside, fraction


def totals(trips):
    done = [t for t in trips if t["done"]]
    return dict(
        completed=len(done),
        unserved=len(trips) - len(done),
        zone_entries=sum(t["entered"] for t in trips),
        journey=sum(t["end"] - t["start"] for t in done) / len(done) if done else None,
        km=sum(t["km"] for t in trips),
        delay=sum(t["delay"] for t in trips),
    )


def run(cfg):
    rand = random.Random(cfg.seed)
    arrivals = [
        (0 if cfg.simultaneous else round(rand.uniform(0, 26), 2), rand.choice(origins))
        for _ in range(cfg.n)
    ]
    ban = frozenset()
    if cfg.road:
        a = tuple(lots[0]["point"])
        b = geo.graph[a][0][0]
        ban = frozenset([(a, b), (b, a)])
    walking = [geo.local(h["exit"], dest, True) for h in lots]
    limit = comfort(Trip(origin=dest, destination=dest, temp=cfg.temp, rain=cfg.rain))
    capacities = [round(h["bike" if cfg.bikes else "car"] * cfg.capacity) for h in lots]
    initial = [round(h["bikes" if cfg.bikes else "used"] * cfg.capacity) for h in lots]

    def simulate(smart):
        used = initial.copy()
        held = [0] * len(lots)
        # Event time then driver ID resolves ties identically on both sides.
        events = [(t, i, "plan", -1) for i, (t, _) in enumerate(arrivals)]
        heapq.heapify(events)
        trips = [
            dict(
                start=t,
                origin=p,
                legs=[],
                entered=False,
                failed=0,
                km=0,
                search=0,
                walk=0,
                cost=0,
                delay=0,
                done=False,
                rerouted=False,
            )
            for t, p in arrivals
        ]
        loads = defaultdict(int)

        def closed(j, t):
            return cfg.closure and j == cfg.facility and t >= 4

        while events:
            now, i, action, target = heapq.heappop(events)
            tr = trips[i]

            def schedule(at, kind, j=-1):
                heapq.heappush(events, (at, i, kind, j))

            def drive(r, j):
                tr["legs"].append(
                    dict(
                        start=now,
                        points=r["points"],
                        target=j,
                        walking=False,
                        meters=r["distance_m"],
                        delay=0,
                        times=[now],
                        delays=[],
                        lengths=[],
                    )
                )
                tr["km"] += r["distance_m"] / 1000
                schedule(now, "edge", j)

            def search(a, b):
                tr.setdefault("search_intervals", []).append([a, b])
                tr["search"] += b - a

            if action == "edge":
                leg = tr["legs"][-1]
                k = len(leg["times"]) - 1
                points = leg["points"]
                if k + 1 == len(points):
                    leg["end"] = now
                    if target < 0:
                        search(now, now + 1)
                        schedule(now + 1, "plan")
                    else:
                        if not smart:
                            search(leg["start"], now)
                        schedule(now, "gate", target)
                    continue
                a, b = points[k : k + 2]
                length, inside, fraction = edge(a, b)
                key = (a, b, int(now))
                delay = max(0, loads[key] - 5) * 0.035 * cfg.traffic
                loads[key] += 1
                duration = (
                    length * (1 + 0.12 * cfg.traffic) + inside * 1.58 * cfg.traffic
                ) / 200 * (1.25 if cfg.rain else 1) + delay
                if inside:
                    tr["entered"] = True
                    tr.setdefault("first_entry", now + fraction * duration)
                leg["times"].append(now + duration)
                leg["lengths"].append(length)
                leg["delays"].append(delay)
                leg["delay"] += delay
                tr["delay"] += delay
                schedule(now + duration, "edge", target)
                continue

            if action == "gate":
                if smart:
                    held[target] -= 1
                if used[target] < capacities[target] and not closed(target, now):
                    used[target] += 1
                    w = walking[target]
                    begin = now + lots[target]["queue"]
                    times = [begin]
                    for a, b in pairwise(w["points"]):
                        times.append(times[-1] + geo.dist(a, b) / 76)
                    tr["legs"].append(
                        dict(
                            start=begin,
                            end=times[-1],
                            points=w["points"],
                            walking=True,
                            meters=w["distance_m"],
                            delay=0,
                            times=times,
                        )
                    )
                    tr.update(
                        parked=now,
                        hub=target,
                        walk=w["distance_m"],
                        cost=lots[target]["price"],
                        end=times[-1],
                        done=True,
                    )
                else:
                    tr["failed"] += 1
                    tr.setdefault("failures", []).append(now)
                    search(now, now + 2)
                    schedule(now + 2, "plan")
                continue

            origin = tr["origin"] if not tr["legs"] else tr["legs"][-1]["points"][-1]
            if not smart and not tr["legs"]:
                drive(road(origin, dest, ban), -1)
                continue
            visited = {leg["target"] for leg in tr["legs"]}
            choices = []
            for j, h in enumerate(lots):
                if j in visited or closed(j, now) or walking[j]["distance_m"] > limit:
                    continue
                value = walking[j]["distance_m"]
                if smart:
                    if j in central or used[j] + held[j] >= capacities[j]:
                        continue
                    r = road(origin, tuple(h["point"]), ban)
                    value = (
                        (r["seconds"] + walking[j]["seconds"]) / 60
                        + h["queue"]
                        + 20 * ((used[j] + held[j]) / capacities[j]) ** 4
                        + r["exposure"] / 60
                    )
                choices.append((value, j))
            if not choices or tr["failed"] >= 5:
                tr.update(end=now, done=False)
                continue
            if tr["failed"]:
                tr["rerouted"] = True
            j = min(choices)[1]
            if smart:
                held[j] += 1
            drive(road(origin, tuple(lots[j]["point"]), ban), j)
        return trips

    traditional, parkflow = simulate(False), simulate(True)
    return dict(
        config=cfg.model_dump(),
        traditional=traditional,
        parkflow=parkflow,
        summary=dict(traditional=totals(traditional), parkflow=totals(parkflow)),
        duration=max(1, math.ceil(max(t["end"] for t in traditional + parkflow))),
        names=[h["name"] for h in lots],
        walk_limit=limit,
        zone=zone,
        capacity=capacities,
        initial=initial,
        lots=[h["point"] for h in lots],
        destination=dest,
    )


states = {}
reset_versions = {}


def reset_user(uid):
    reset_versions[uid] = reset_versions.get(uid, 0) + 1
    states.pop(uid, None)


def start(uid, p):
    version = reset_versions.get(uid, 0)
    data = run(p)
    with db.write() as c:
        if version != reset_versions.get(uid, 0):
            from fastapi import HTTPException

            raise HTTPException(409, "Demo reset during calculation. Start again.")
        rid = c.execute(
            db.runs.insert().values(uid=uid, data=p.model_dump())
        ).inserted_primary_key[0]
        c.execute(db.metrics.insert().values(run=rid, data=data))
    with db.lock:
        if version == reset_versions.get(uid, 0):
            data["run_id"] = rid
            states[uid] = dict(
                result=data, started=time.monotonic(), elapsed=0, speed=p.speed
            )
    return data


class Playback(BaseModel):
    run_id: int
    minute: float = Field(ge=0, allow_inf_nan=False)
    speed: Literal[1, 2, 5, 10]
    playing: bool


def sync(uid, p):
    state = states.get(uid)
    if not state or state["result"]["run_id"] != p.run_id:
        return {"synced": False}
    state.update(
        elapsed=min(p.minute, state["result"]["duration"]) / p.speed,
        speed=p.speed,
        started=time.monotonic() if p.playing else None,
    )
    return {"synced": True}


def control(uid, action):
    if action == "reset":
        states.pop(uid, None)
    if uid in states:
        s = states[uid]
        if action == "pause" and s["started"] is not None:
            s["elapsed"] += time.monotonic() - s["started"]
            s["started"] = None
        if action == "resume" and s["started"] is None:
            s["started"] = time.monotonic()
    return {"state": action}


def read(uid):
    s = states.get(uid)
    if not s:
        return {}
    s = s.copy()
    elapsed = s["elapsed"] + (
        time.monotonic() - s["started"] if s["started"] is not None else 0
    )
    return {
        **s["result"],
        "minute": min(s["result"]["duration"], elapsed * s["speed"]),
    }
