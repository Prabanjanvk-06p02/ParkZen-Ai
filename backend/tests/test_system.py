import asyncio, os, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

tmp = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = "sqlite:///" + str(Path(tmp.name) / "test.db")
os.environ["APP_ENV"] = "local"
from backend.app import (
    db,
    inventory as inv,
    interceptor as algo,
    routing as geo,
    simulation as sim,
)
from backend.app.main import app, Hold

db.meta.create_all(db.engine)
db.init()


@pytest.fixture(scope="session", autouse=True)
def cleanup():
    yield
    db.engine.dispose()
    tmp.cleanup()


q = algo.Trip(origin=db.fixture("destinations.json")[8]["point"], destination=sim.dest)


def current():
    with db.engine.connect() as c:
        return inv.city(c, "demo", "car")


def calc(trip=q, **updates):
    data = current()
    data.update(updates)
    return asyncio.run(algo.compare(trip, **data))


@pytest.fixture
def client():
    with db.write() as c:
        db.seed(c, True)
    with TestClient(app) as cl:
        yield cl


def test_inside():
    assert geo.contains(sim.zone, sim.dest)


def test_outside():
    assert not geo.contains(sim.zone, q.origin)
    assert calc(q.model_copy(update={"destination": q.origin}))["zone"] is None


def test_boundary():
    assert geo.contains(sim.zone, sim.zone["geometry"]["coordinates"][0][0][::-1])


def test_inside_lot():
    assert not algo.eligible(current()["hubs"][8], q, sim.zone, [])


def test_outside_lot():
    assert algo.eligible(current()["hubs"][0], q, sim.zone, [])


def test_closed_arrival():
    assert calc(hubs=[dict(current()["hubs"][0], closes="18:01")])["options"] == []


def test_wrong_vehicle():
    assert not algo.eligible(dict(current()["hubs"][0], car=0), q, sim.zone, [])


def test_empty():
    assert calc(hubs=[])["options"] == []


def test_full():
    assert not calc(hubs=[dict(h, available=0) for h in current()["hubs"]])["options"]


def test_distance():
    r = calc()
    assert all(
        geo.dist(o["hub"]["exit"], q.destination) - 1 <= o["walk"]["meters"] <= 600
        for o in r["options"]
    )


def test_approach():
    r = calc()
    assert r["direct"]["exposure"] > 0
    assert r["options"][0]["drive"]["exposure"] == 0


@pytest.mark.parametrize(
    "temp,rain,limit",
    [
        (25, False, 800),
        (30, False, 600),
        (38, False, 600),
        (41, False, 350),
        (31, True, 250),
    ],
)
def test_weather(temp, rain, limit):
    assert algo.comfort(q.model_copy(update=dict(temp=temp, rain=rain))) == limit


@pytest.mark.parametrize("part", list(db.weights))
def test_components(part):
    for o in calc()["options"]:
        assert 0 <= o["parts"][part] <= 100
        total = (
            sum(o["parts"][k] * w / 100 for k, w in db.weights.items()) - o["penalty"]
        )
        assert o["score"] == pytest.approx(algo.clamp(total), abs=0.1)


def test_rank():
    a = calc(q.model_copy(update=dict(profile="Cheapest")))["options"]
    assert a[0]["hub"]["price"] == min(o["hub"]["price"] for o in a)


def test_predictions():
    h = current()["hubs"][0]
    p = algo.forecast(h, q, 30)
    assert p["expected"] == pytest.approx(
        h["available"] - p["incoming"] + p["departures"], abs=0.0002
    )
    assert p["predicted"] == int(p["expected"])


def test_cache():
    calc()
    assert calc()["options"][0]["walk"]["cached"]


def test_live_failure(monkeypatch):
    async def fail(*args, **kwargs):
        raise TimeoutError

    monkeypatch.setattr(geo.httpx.AsyncClient, "get", fail)
    r = calc(q.model_copy(update={"mode": "live"}))
    assert r["direct"]["source"] == "Local schematic"
    assert not r["options"]


def test_websocket_and_transfer(client):
    h = client.get("/api/parking").json()[0]
    with client.websocket_connect("/ws/parking") as ws:
        v = ws.receive_json()["version"]
        b = client.post("/api/holds", json={"hub": h["id"]}).json()
        assert ws.receive_json()["version"] > v

    def snapshot():
        return client.get("/api/parking/" + str(h["id"])).json()

    assert snapshot()["available"] == h["available"] - 1
    path = "/api/reservations/" + b["code"]
    assert client.post(path + "/check-in").status_code == 200
    assert client.post(path + "/check-in").status_code == 409
    assert snapshot()["available"] == h["available"] - 1
    assert client.post(path + "/check-out").status_code == 200
    assert snapshot()["available"] == h["available"]
    assert len(client.get("/api/profile").json()["rewards"]) == 1


def test_expiry(client):
    h = client.get("/api/parking").json()[0]
    b = client.post("/api/holds", json={"hub": h["id"]}).json()
    with db.write() as c:
        c.execute(
            db.bookings.update()
            .where(db.bookings.c.code == b["code"])
            .values(expires=time.time() - 1)
        )
        assert inv.expire(c) == 1
    assert client.get("/api/parking").json()[0]["available"] == h["available"]


def test_simultaneous_reservations(client):
    h = client.get("/api/parking").json()[0]
    with db.write() as c:
        inv.adjust(c, h, "car", h["car"] - 3)
        ids = [
            c.execute(
                db.users.insert().values(email=str(n) + "@test.local", role="driver")
            ).inserted_primary_key[0]
            for n in range(24)
        ]

    def take(uid):
        with db.write() as c:
            try:
                return bool(
                    inv.create(
                        c, SimpleNamespace(mode="demo", id=uid), Hold(hub=h["id"]), True
                    )
                )
            except inv.HTTPException as e:
                assert e.status_code == 409
                return False

    with ThreadPoolExecutor(12) as pool:
        assert sum(pool.map(take, ids)) == 3
    assert client.get("/api/parking").json()[0]["available"] == 0


def test_reroute(client):
    h = calc()["options"][0]["hub"]
    path = "/api/operator/parking/" + str(h["id"])
    assert client.patch(path, json={"closed": True}).status_code == 403
    assert (
        client.patch(
            path, json={"closed": True}, headers={"x-role": "operator"}
        ).status_code
        == 200
    )
    assert calc()["options"][0]["hub"]["id"] != h["id"]


def test_live_isolation(client):
    headers = {"X-Mode": "live", "X-Role": "admin"}
    assert client.get("/api/parking", headers=headers).status_code == 401
    tok = client.post(
        "/api/auth/register",
        json={"email": "test@example.org", "password": "not-a-real-user"},
    ).json()["token"]
    headers["Authorization"] = "Bearer " + tok
    assert client.get("/api/parking", headers=headers).json() == []
    assert client.get("/api/admin/analytics", headers=headers).status_code == 403
    assert client.post("/api/demo/reset", headers=headers).status_code == 403


def test_reproducible():
    a = sim.run(sim.Config())
    b = sim.run(sim.Config(speed=10))
    for k in ["traditional", "parkflow"]:
        assert a[k] == b[k]
        assert len(a[k]) == 100
        assert all(
            sum(t.get("hub") == j for t in a[k]) + a["initial"][j] <= cap
            for j, cap in enumerate(a["capacity"])
        )


def test_no_winner():
    r = sim.run(sim.Config(rain=True))
    assert sum(t["done"] for t in r["traditional"]) > sum(
        t["done"] for t in r["parkflow"]
    )


def box(w, e, index=50):
    return dict(
        index=index,
        geometry=dict(
            type="Polygon", coordinates=[[[w, -1], [e, -1], [e, 1], [w, 1], [w, -1]]]
        ),
    )


def test_hole_and_boundary():
    z = box(-2, 2)
    z["geometry"]["coordinates"].append(
        [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5], [-1, -0.5]]
    )
    assert not geo.contains(z, (0, 0))
    assert geo.contains(z, (0, 1))
    assert geo.segment((0, -3), (0, 3), geo.regions(z))[0] == pytest.approx(
        2 * geo.dist((0, 0), (0, 1))
    )


def test_overlap_repeated_traversal_and_touch():
    regions = geo.regions([box(0, 2), box(1, 3, 90)])
    a, b = (0, -1), (0, 4)
    unit = geo.dist((0, 0), (0, 1))
    assert geo.exposure([a, b, b, a], regions) == pytest.approx((6 * unit, 4.6 * unit))
    assert geo.segment((0, -1), (1, 0), regions) == (0, 0)


@pytest.mark.parametrize("field", ["entrance", "point", "exit"])
def test_every_access_point(field):
    h = current()["hubs"][0]
    assert not algo.eligible({**h, field: q.destination}, q, [box(-1, 1), sim.zone], [])


def test_zero_distance_and_walk_gate(monkeypatch):
    assert geo.local(sim.dest, sim.dest, True)["seconds"] == 0
    original = geo.route

    async def detour(client, a, b, walk, *args, **kw):
        r = await original(client, a, b, walk, *args, **kw)
        return dict(r, distance_m=600.001) if walk else r

    monkeypatch.setattr(geo, "route", detour)
    res = calc()
    assert not res["options"] and res["rejected"]["walk_limit"] > 0


def test_baseline_can_lose_tie_or_win():
    direct = {"seconds": 60}
    algo.baseline(
        direct,
        sim.zone,
        q.model_copy(update={"baseline_walk": 0, "baseline_search": 0}),
    )
    for seconds, result in [(61, "direct"), (60, "tie"), (59, "parking")]:
        o = dict(seconds=seconds, total=1 if seconds <= 60 else 2)
        assert algo.compare_totals([o], direct) == result
        assert o["saved_seconds"] == 60 - seconds
    assert algo.compare_totals([o], None) == "parking" and o["saved"] is None


def test_forecast_fractional_and_bounded():
    h = dict(current()["hubs"][0], entry_rate=1, exit_rate=0)
    p = algo.forecast(h, q, 0.5)
    assert p["incoming"] > 0 and algo.forecast(
        h, q.model_copy(update=dict(event=True, rain=True)), 0.5
    )["incoming"] == pytest.approx(1.7 * p["incoming"], abs=0.0002)
    assert algo.forecast(h, q, 10000)["predicted"] == 0
    assert algo.forecast(dict(h, closed=True), q, 0)["predicted"] == 0
    with pytest.raises(ValueError):
        algo.forecast(h, q, -1)


@pytest.mark.parametrize("used,tier", [(69, 0), (70, 7), (85, 18), (95, 18), (96, 40)])
def test_load_boundaries(used, tier):
    h = dict(car=100, available=100 - used, incoming=0, queue=0)
    assert algo.penalties(h, q, 0, 0, dict(predicted=100 - used))["utilisation"] == tier


def test_weight_normalisation():
    o = calc()["options"][0]
    args = (o["hub"], q, 10, 350, 0, o["forecast"])
    assert algo.scoring(*args, db.weights) == algo.scoring(
        *args, {k: v * 2 for k, v in db.weights.items()}
    )
    with pytest.raises(ValueError):
        algo.scoring(*args, dict.fromkeys(db.weights, 0))


def test_provider_cost_and_snap_validation():
    r = dict(geometry=dict(coordinates=[[0, 0], [0.001, 0]]), distance=112, duration=85)
    out = geo.decoded(r, "foot", (0, -0.0001), (0, 0.001), None, True)
    assert out["distance_m"] == pytest.approx(112 + geo.dist((0, 0), (0, -0.0001)))
    for bad in [
        dict(distance=0),
        dict(duration=float("nan")),
        dict(distance=-1),
        dict(geometry=dict(coordinates=[])),
    ]:
        with pytest.raises(ValueError):
            geo.decoded({**r, **bad}, "foot", (0, 0), (0, 0.001), None, True)


def test_no_route_is_not_bypassed(monkeypatch):
    async def response(*args, **kwargs):
        return geo.httpx.Response(200, json={"code": "NoRoute"})

    monkeypatch.setattr(geo.httpx.AsyncClient, "get", response)
    res = calc(q.model_copy(update=dict(mode="live")))
    assert res["direct"] is None and res["degraded"]


def test_current_path_and_overnight_rule():
    r = dict(
        box(0, 2),
        kind="closure",
        vehicles=["car"],
        enabled=True,
        start="2027-01-01",
        end="2027-02-01",
        hours="17:00-05:00",
    )
    trip = q.model_copy(update=dict(current_path=[(0, -1), (0, 3)]))
    assert calc(trip, rules=[r])["path_blocked"]
    assert not calc(trip.model_copy(update=dict(hour=6)), rules=[r])["path_blocked"]


def test_replacement_and_duplicate(client):
    a, b = calc()["options"][:2]
    code = client.post("/api/holds", json=dict(hub=a["hub"]["id"])).json()["code"]
    assert client.post("/api/holds", json=dict(hub=b["hub"]["id"])).status_code == 409
    assert (
        client.post("/api/holds", json=dict(hub=999999, replace_code=code)).status_code
        == 404
    )
    url = "/api/reservations/" + code
    assert client.get(url).json()["status"] == "held"
    assert (
        client.post(
            "/api/holds", json=dict(hub=b["hub"]["id"], replace_code=code)
        ).status_code
        == 200
    )
    assert client.get(url).json()["status"] == "cancelled"


def test_last_hold_keeps_route(client):
    h = calc()["options"][0]["hub"]
    code = client.post("/api/holds", json=dict(hub=h["id"])).json()["code"]
    with db.write() as c:
        inv.adjust(c, h, "car", h["car"] - 1)
    r = client.post(
        "/api/routes/compare", json=dict(q.model_dump(), booking_code=code)
    ).json()
    assert r["held_route"]["hub"]["available"] == 0
    assert all(o["hub"]["id"] != h["id"] for o in calc()["options"])


def test_allocator_updates_inventory(client):
    r = client.post("/api/interceptor/allocate", json=q.model_dump())
    assert r.status_code == 200
    b = r.json()["booking"]
    assert b["hub"] == r.json()["option"]["hub"]["id"]
    assert (
        client.post("/api/interceptor/allocate", json=q.model_dump()).status_code == 409
    )


def test_prediction_endpoint_uses_observed_flows(client):
    h = current()["hubs"][0]
    with db.write() as c:
        inv.adjust(c, h, "car", h["occupied"] + 4)
    updated = current()["hubs"][0]
    assert updated["entry_rate"] >= 4 / 15
    r = client.get(f"/api/parking/{h['id']}/prediction").json()
    assert r[1]["incoming"] == algo.forecast(updated, q, 15)["incoming"]


def test_malformed_cache_and_provider_recovery(monkeypatch):
    async def invalid(key):
        return dict(
            points=[],
            distance_m=-1,
            seconds=0,
            meters=0,
            minutes=0,
            source="broken",
            estimated=False,
        )

    monkeypatch.setattr(geo, "cached", invalid)
    monkeypatch.setattr(geo, "token", "test")
    monkeypatch.setenv("OSRM_FOOT_URL", "https://foot.invalid/route/v1/foot")

    async def get(self, url, **kwargs):
        route = dict(
            geometry=dict(coordinates=[[0, 0], [0.001, 0]]), distance=120, duration=90
        )
        body = {} if "mapbox" in url else dict(code="Ok", routes=[route])
        return geo.httpx.Response(200, json=body, request=geo.httpx.Request("GET", url))

    monkeypatch.setattr(geo.httpx.AsyncClient, "get", get)

    async def fetch():
        async with geo.httpx.AsyncClient() as client:
            return await geo.route(
                client, (0, 0), (0, 0.001), True, None, frozenset(), True
            )

    route = asyncio.run(fetch())
    assert (
        route["source"] == "OSRM foot"
        and route["distance_m"] == 120
        and not route["estimated"]
    )


def test_simultaneous_same_owner(client):
    from threading import Barrier

    gate = Barrier(8)

    def reserve(i):
        gate.wait(timeout=10)
        return client.post("/api/holds", json={"hub": i + 1}).status_code

    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(reserve, range(8)))
    assert codes.count(200) == 1 and codes.count(409) == 7


def test_paired_edge_trace():
    from itertools import pairwise
    from collections import defaultdict

    result = sim.run(sim.Config())
    assert [(t["origin"], t["start"]) for t in result["traditional"]] == [
        (t["origin"], t["start"]) for t in result["parkflow"]
    ]
    for side in ("traditional", "parkflow"):
        bins = defaultdict(list)
        for i, tr in enumerate(result[side]):
            point = tr["origin"]
            now = tr["start"]
            for leg in tr["legs"]:
                times = leg["times"]
                assert leg["points"][0] == point and now <= leg["start"]
                assert times[0] == leg["start"] and times[-1] == leg["end"]
                assert len(times) == len(leg["points"]) and all(
                    a < b for a, b in pairwise(times)
                )
                for k, (a, b) in enumerate(pairwise(leg["points"])):
                    assert any(other == b for other, *_ in geo.graph[a])
                    if not leg["walking"]:
                        bins[a, b, int(times[k])].append(
                            (times[k], i, leg["delays"][k])
                        )
                point = leg["points"][-1]
                now = leg["end"]
            if tr["done"]:
                assert point == sim.dest and tr["end"] == now
        for entries in bins.values():
            for rank, (_, _, delay) in enumerate(sorted(entries)):
                assert delay == pytest.approx(0.035 * max(0, rank - 5))
        assert result["summary"][side]["completed"] == sum(
            t["done"] for t in result[side]
        )


@pytest.mark.parametrize(
    "options",
    [
        dict(traffic=2),
        dict(capacity=0.5),
        dict(closure=True, facility=2),
        dict(rain=True),
        dict(road=True, simultaneous=False, bikes=True),
    ],
)
def test_scenarios_match_and_respect_capacity(options):
    result = sim.run(sim.Config(**options))
    assert [t["origin"] for t in result["traditional"]] == [
        t["origin"] for t in result["parkflow"]
    ]
    for side in ("traditional", "parkflow"):
        for j, cap in enumerate(result["capacity"]):
            parked = [t for t in result[side] if t.get("hub") == j]
            assert result["initial"][j] + len(parked) <= cap
            if options.get("closure") and j == options["facility"]:
                assert all(t["parked"] < 4 for t in parked)
        assert all(tr["walk"] <= result["walk_limit"] for tr in result[side])


def test_playback_cannot_change_results(client):
    result = client.post("/api/simulation/start", json={"n": 10}).json()
    for speed in (1, 2, 5, 10):
        p = dict(minute=4.75, speed=speed, playing=False, run_id=result["run_id"])
        assert client.post("/api/simulation/playback", json=p).json()["synced"]
        reread = client.get("/api/simulation/export").json()
        assert reread["minute"] == pytest.approx(4.75)
        assert result["summary"] == reread["summary"]
    assert not client.post("/api/simulation/playback", json=dict(p, run_id=-1)).json()[
        "synced"
    ]


def test_reset_preserves_live_simulation(client):
    token = client.post(
        "/api/auth/register",
        json=dict(email="pilot@qa.test", password="test-only-passphrase"),
    ).json()["token"]
    live = {"x-mode": "live", "Authorization": "Bearer " + token}
    original = client.post("/api/simulation/start", headers=live, json={"n": 10}).json()
    for _ in range(2):
        client.post("/api/simulation/start", json={"n": 10})
        assert client.post("/api/demo/reset").is_success
        assert client.get("/api/simulation/metrics").json() == {}
        assert (
            client.get("/api/simulation/metrics", headers=live).json()["run_id"]
            == original["run_id"]
        )
        assert client.get("/api/parking").json()[0]["available"] == 24


def test_dashboard_impact_tracks_claim_not_name(client):
    h = client.get("/api/parking").json()[0]
    b = client.post("/api/holds", json={"hub": h["id"]}).json()
    client.post("/api/reservations/" + b["code"] + "/check-in").raise_for_status()

    def get():
        data = client.get("/api/admin/analytics", headers={"x-role": "admin"}).json()
        assert data["places"][8]["point"] == list(q.origin)
        return data["bookings"][0]

    assert not get()["credit"].get("avoid")
    client.post("/api/rewards/" + b["code"] + "/avoid").raise_for_status()
    assert get()["credit"]["avoid"] == 5
