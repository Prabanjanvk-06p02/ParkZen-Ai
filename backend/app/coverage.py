"""Synthetic, demand-loaded neighbourhood inventory, confined to local demo."""

import random
from . import db, routing


def fill(c, point):
    lat, lon = point
    if not (21.0 <= lat <= 21.29 and 78.93 <= lon <= 79.25):
        return 0
    places = db.fixture("destinations.json") + db.fixture("nagpur.json")["places"]
    owner = c.scalar(
        db.select(db.users.c.id).where(db.users.c.email == "operator@demo.local")
    )
    existing = {
        r.data.get("grid")
        for r in c.execute(db.select(db.hubs).where(db.hubs.c.mode == "demo"))
    }
    count = 0
    y = round((lat - 21) * 111200 / 340)
    x = round((lon - 79) * 103850 / 340)
    for i in range(x - 3, x + 4):
        for j in range(y - 3, y + 4):
            key = f"{i}:{j}"
            if key in existing:
                continue
            rng = random.Random(key)
            coords = [
                round(21 + (j * 340 + rng.randint(-32, 32)) / 111200, 6),
                round(79 + (i * 340 + rng.randint(-32, 32)) / 103850, 6),
            ]
            if (
                routing.dist(coords, point) > 1010
                or routing.dist(coords, places[0]["point"]) < 820
            ):
                continue
            area = min(places, key=lambda h: routing.dist(h["point"], coords))["name"]
            home = (i + j) % 3 != 0
            car = rng.randint(2, 6) if home else rng.randint(10, 35)
            bike = car * 2
            name = (
                area
                + (" · Home bay " if home else " · Community lot ")
                + str((i + 50) * 100 + j)
            )
            hub = dict(
                name=name,
                grid=key,
                residential=home,
                area=area,
                address=area + ", Nagpur · Simulated site",
                point=coords,
                entrance=coords,
                exit=coords,
                car=car,
                bike=bike,
                used=rng.randrange(car),
                bikes=rng.randrange(bike),
                price=rng.choice([10, 15, 20]),
                opens="00:00",
                closes="23:59",
                accessible=not home,
                covered=home,
                cctv=False,
                ev=False,
                security=None,
                confidence=80,
                queue=1,
                verified=False,
                closed=False,
                operator="Demo host",
                participating=True,
            )
            db.addhub(c, hub, owner, "demo")
            count += 1
    return count
