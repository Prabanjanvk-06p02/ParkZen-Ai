"""Run with python -m scripts.benchmark_requests in a fresh process."""

import asyncio, os, tempfile, time
from collections import Counter
from pathlib import Path
from types import SimpleNamespace
import httpx
from fastapi import Request
from sqlalchemy import select

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    DATABASE_URL="sqlite:///" + str(Path(tmp.name) / "burst.db"),
    APP_ENV="local",
    REDIS_URL="",
    MAPBOX_TOKEN="",
)
from backend.app import db, inventory as inv, simulation as sim
from backend.app.main import app, actor

N = 100
db.meta.create_all(db.engine)
db.init()
with db.write() as c:
    ids = [
        c.execute(
            db.users.insert().values(email=f"driver{i}@bench.test", role="driver")
        ).inserted_primary_key[0]
        for i in range(N)
    ]


async def driver(request: Request):
    return SimpleNamespace(
        id=ids[int(request.headers["x-driver"])], mode="demo", role="driver"
    )


app.dependency_overrides[actor] = driver


async def run(path):
    with db.write() as c:
        db.seed(c, True)
        hubs = inv.snapshot(c, "demo", "car")
    first = hubs[0]
    manual = path.endswith("reservations")
    body = (
        {"hub": first["id"]}
        if manual
        else {
            "origin": db.fixture("destinations.json")[8]["point"],
            "destination": sim.dest,
        }
    )
    gate = asyncio.Barrier(N + 1)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://bench"
    ) as client:

        async def submit(i):
            await gate.wait()
            r = await client.post(path, json=body, headers={"x-driver": str(i)})
            assert r.status_code in (200, 409), r.text
            obj = r.json()
            return time.perf_counter(), obj.get(
                "booking", obj
            ) if r.status_code == 200 else None

        tasks = [asyncio.create_task(submit(i)) for i in range(N)]
        while gate.n_waiting < N:
            await asyncio.sleep(0)
        start = time.perf_counter()
        await gate.wait()
        results = await asyncio.gather(*tasks)
    times = sorted(1000 * (end - start) for end, _ in results)
    accepted = [b for _, b in results if b]
    counts = Counter(b["hub"] for b in accepted)
    with db.engine.connect() as c:
        codes = c.scalars(
            select(db.bookings.c.code).where(
                db.bookings.c.status.in_(["held", "reserved"])
            )
        ).all()
        remaining = inv.snapshot(c, "demo", "car")
    assert (
        len(set(codes))
        == len(codes)
        == len(accepted)
        == len({b["uid"] for b in accepted})
    )
    assert set(codes) == {b["code"] for b in accepted}
    for h in hubs:
        assert counts[h["id"]] <= h["available"]
    for h in remaining:
        assert h["occupied"] + h["incoming"] <= h["car"]
        assert h["incoming"] == counts[h["id"]]
    if manual:
        assert len(accepted) == first["available"]
    else:
        assert len(counts) > 1
    print(
        path,
        "accepted",
        len(accepted),
        "409",
        N - len(accepted),
        "by hub",
        dict(counts),
        "p50/p95/p99/max ms",
        *[round(times[i], 2) for i in (49, 94, 98, 99)],
        "rps",
        round(N * 1000 / times[-1], 2),
    )


async def main():
    for path in ("/api/reservations", "/api/interceptor/allocate"):
        await run(path)


try:
    asyncio.run(main())
finally:
    app.dependency_overrides.clear()
    db.engine.dispose()
    tmp.cleanup()
