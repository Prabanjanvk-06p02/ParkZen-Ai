"""Refresh the Nagpur OSM directory from Overpass JSON. Attribution and ODbL apply."""

import json, sys
from pathlib import Path
import httpx

query = '[out:json][timeout:25][bbox:21.00,78.93,21.29,79.25];(node[amenity=parking];way[amenity=parking];node[place~"^(suburb|neighbourhood|quarter|locality|village|town)$"][name];);out center;'
data = (
    json.loads(Path(sys.argv[1]).read_bytes())
    if len(sys.argv) > 1
    else httpx.get(
        "https://overpass-api.de/api/interpreter",
        params={"data": query},
        timeout=90,
        headers={"User-Agent": "ParkFlow-Nagpur/1.0 demo data import"},
    )
    .raise_for_status()
    .json()
)
if data.get("remark"):
    raise ValueError(data["remark"])
places = []
parking = []
for e in data["elements"]:
    loc = e.get("center", e)
    point = [loc["lat"], loc["lon"]]
    t = e["tags"]
    name = t.get("name:en") or t.get("name")
    if t.get("amenity") == "parking":
        kind = (
            "Residential"
            if t.get("parking") == "residential" or t.get("access") == "residents"
            else "Parking"
        )
        parking.append(
            dict(
                id=e["type"] + "/" + str(e["id"]),
                point=point,
                name=name or "Mapped parking " + str(len(parking) + 1),
                kind=kind,
                access=t.get("access", "Access unknown"),
                capacity=t.get("capacity", "unknown"),
            )
        )
    elif name:
        places.append(dict(name=name, point=point))
if not places or not parking:
    raise ValueError("Incomplete extract")
out = Path(__file__).resolve().parents[1] / "data/nagpur.json"
out.write_text(
    json.dumps(
        dict(
            source="© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright",
            timestamp=data["osm3s"]["timestamp_osm_base"],
            places=places,
            parking=parking,
        ),
        ensure_ascii=False,
        indent=1,
    ),
    encoding="utf8",
)
print(len(places), len(parking))
