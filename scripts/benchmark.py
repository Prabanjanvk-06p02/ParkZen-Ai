"""Isolated benchmark. No live provider traffic or operational writes."""

import os, tempfile, asyncio, time, statistics
from pathlib import Path
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    DATABASE_URL="sqlite:///" + str(Path(tmp.name) / "bench.db"),
    APP_ENV="local",
    REDIS_URL="",
)
from backend.app import db, simulation as sim, interceptor as algo, inventory as inv
from backend.app.main import Hold

db.meta.create_all(db.engine)
db.init()
q = algo.Trip(origin=db.fixture("destinations.json")[8]["point"], destination=sim.dest)


async def measure():
    def data():
        with db.engine.connect() as conn:
            return inv.city(conn, "demo", "car")

    times = []
    for _ in range(31):
        start = time.perf_counter()
        result = await algo.compare(q, **data())
        times.append((time.perf_counter() - start) * 1000)
    print(
        "Initial ms",
        round(times[0], 2),
        "warm median ms",
        round(statistics.median(times[1:]), 2),
        "cached",
        result["options"][0]["walk"]["cached"],
    )


asyncio.run(measure())
for n in [100, 500]:
    start = time.perf_counter()
    r = sim.run(sim.Config(n=n))
    print(n, "paired simulation ms", round((time.perf_counter() - start) * 1000, 2))
    for k in ("traditional", "parkflow"):
        ts = r[k]
        ok = [t for t in ts if t["done"]]
        print(
            k,
            len(ok),
            "completed,",
            sum(t["entered"] for t in ts),
            "exposed,",
            round(statistics.mean(t["end"] - t["start"] for t in ok), 2),
            "mins,",
            round(sum(t["km"] for t in ts), 2),
            "vehicle km",
        )
with db.write() as c:
    uids = [
        c.execute(
            db.users.insert().values(email=str(i) + "@bench.test", role="driver")
        ).inserted_primary_key[0]
        for i in range(100)
    ]


from threading import Barrier

gate = Barrier(100)


def book(uid):
    gate.wait(timeout=30)
    try:
        with db.write() as c:
            inv.create(c, SimpleNamespace(mode="demo", id=uid), Hold(hub=1), False)
        return 1
    except inv.HTTPException as exc:
        assert exc.status_code == 409
        return 0


start = time.perf_counter()
with ThreadPoolExecutor(100) as pool:
    print(
        sum(pool.map(book, uids)),
        "accepted / 100, elapsed ms",
        round((time.perf_counter() - start) * 1000, 2),
    )
db.engine.dispose()
tmp.cleanup()
