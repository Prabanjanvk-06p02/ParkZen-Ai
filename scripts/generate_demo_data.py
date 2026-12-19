"""Deterministic schematic fixture generator. XY are roughly 90 metre blocks."""

import csv, json, random, math
from pathlib import Path

D = Path(__file__).resolve().parents[1] / "data"
D.mkdir(exist_ok=True)
rng = random.Random(2027)


def put(file, data):
    (D / file).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
    )


def point(x, y):
    return [
        round(21.1435 + (y * 87 + x * 17 + 12 * math.sin(x)) / 111200, 6),
        round(79.084 + (x * 89 - y * 16 + 10 * math.sin(y)) / 103850, 6),
    ]


def collection(items):
    return dict(type="FeatureCollection", features=items)


def feat(t, coords, props):
    return dict(
        type="Feature", geometry=dict(type=t, coordinates=coords), properties=props
    )


places = [
    ("Sitabuldi", 0, 0),
    ("Itwari", 30, 8),
    ("Gandhibagh", 21, 10),
    ("Mahal", 22, -5),
    ("Dharampeth", -24, 7),
    ("Sadar", -6, 28),
    ("Gokulpeth", -32, 15),
    ("Medical Square", 15, -28),
]
dest = []
zones = []
hubs = []
rules = []
for j, (name, x, y) in enumerate(places):
    here = point(x, y)
    dest.append(dict(name=name + (" Main Road" if not j else ""), point=here))
    ring = [
        point(x + u, y + v)[::-1]
        for u, v in [
            (-2.1, -0.9),
            (-1.5, 1.6),
            (0.5, 2),
            (1.9, 1),
            (1.7, -1.6),
            (-0.4, -1.9),
            (-2.1, -0.9),
        ]
    ]
    zones.append(
        feat(
            "Polygon",
            [ring],
            dict(
                id=j + 1,
                name=name,
                index=[94, 83, 76, 67, 62, 59, 54, 88][j],
                peak="17:00–20:00",
                restrictions="Simulated market access",
                rules="Use designated lots",
                source="Synthetic",
                verified=False,
                verified_at=None,
            ),
        )
    )
    for i, (u, v) in enumerate(
        [
            (-3, -1),
            (-4, 1),
            (-1, -3),
            (2, -2),
            (3, 1),
            (0, 4),
            (-5, -2),
            (5, -1),
            (1, 0),
        ]
        if not j
        else [(-3, -1), (1, 3), (3, -2), (-4, 1)]
    ):
        p = point(x + u, y + v)
        cap = [60, 80, 48, 65, 110, 52, 90, 70, 25][i]
        hubs.append(
            dict(
                id=len(hubs) + 1,
                name=(
                    [
                        "Variety Square",
                        "Morris College",
                        "Munje Square",
                        "Metro East",
                        "Cotton Market",
                        "Fort Road",
                        "Rani Jhansi Square",
                        "Station Link",
                        "Market Central",
                    ][i]
                    if not j
                    else name + [" West", " North", " East", " Plaza"][i]
                )
                + " Parking",
                point=p,
                entrance=p,
                exit=p,
                area=name,
                address=f"{name}, Nagpur",
                car=cap,
                bike=cap * 2,
                used=[36, 53, 32, 43, 90, 33, 65, 33, 23][i],
                bikes=rng.randrange(cap, 2 * cap),
                price=[20, 15, 25, 30, 10, 25, 12, 30, 40][i],
                queue=[1, 2, 1, 3, 4, 2, 2, 3, 4][i],
                covered=i % 3 != 1,
                cctv=i != 5,
                ev=i % 2 == 0,
                accessible=i % 2 == 0,
                security=4 + i % 2,
                confidence=95 - i * 2,
                operator="ParkFlow Demo",
                verified=False,
                participating=True,
                opens="00:00",
                closes="23:59",
                closed=False,
            )
        )
    rules.append(
        dict(
            id=j + 1,
            kind="no-parking",
            description=name + " simulated street parking restriction",
            geometry=zones[-1]["geometry"],
            vehicles=["car", "bike"],
            start="2020-01-01",
            end="2099-12-31",
            hours="00:00-23:59",
            url="",
            verified_at=None,
            verified=False,
            enabled=True,
        )
    )
for name, x, y in [
    ("Shankar Nagar", -14, -6),
    ("Zero Mile", -4, 8),
    ("Nagpur Junction", 12, 10),
    ("Civil Lines", -15, 19),
    ("Futala Lake", -39, 24),
    ("Ramdaspeth", -13, -10),
    ("Dhantoli", -4, -11),
    ("Maharajbagh Zoo", -10, 3),
    ("Cotton Market", 8, -4),
    ("Kasturchand Park", -2, 15),
]:
    dest.append(dict(name=name, point=point(x, y)))
put("destinations.json", dest)
put("parking_hubs.json", hubs)
put("traffic_rules.json", rules)
put("congestion_zones.geojson", collection(zones))
streets = []
for axis, lo, hi, a, b in [(0, -35, 36, -46, 42), (1, -46, 42, -35, 36)]:
    for k in range(lo, hi + 1):
        streets.append(
            feat(
                "LineString",
                [
                    (point(i, k) if not axis else point(k, i))[::-1]
                    for i in range(a, b + 1)
                ],
                dict(main=k % 5 == 0 or k in (-1, -6, 3)),
            )
        )
for k in [-24, -11, 2, 15]:
    streets.append(
        feat(
            "LineString",
            [point(i, i + k)[::-1] for i in range(-46, 43) if -35 <= i + k <= 36],
            dict(main=True),
        )
    )
put("demo_road_network.geojson", collection(streets))
with (D / "occupancy_history.csv").open("w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["hub", "weekday", "hour", "utilization"])
    for h in hubs:
        for day in range(7):
            for t in range(24):
                w.writerow(
                    [
                        h["id"],
                        day,
                        t,
                        round(
                            0.2
                            + 0.28 * math.exp(-(((t - 12) / 4) ** 2))
                            + (0.55 + 0.1 * (day >= 5))
                            * math.exp(-(((t - 18) / 3) ** 2))
                            + rng.random() * 0.06,
                            3,
                        ),
                    ]
                )
