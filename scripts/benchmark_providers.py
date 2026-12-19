"""Explicitly opt in to one OSRM query using only the public synthetic demo points."""

import asyncio
import time
import httpx
from backend.app.db import fixture


async def main():
    points = fixture("destinations.json")
    coords = ";".join(
        f"{lon},{lat}" for lat, lon in [points[8]["point"], points[0]["point"]]
    )
    async with httpx.AsyncClient(timeout=3.5) as client:
        start = time.perf_counter()
        try:
            r = await client.get(
                "https://router.project-osrm.org/route/v1/driving/" + coords,
                params={"overview": "false"},
            )
            r.raise_for_status()
            print(
                "OSRM", r.json()["code"], "route count", len(r.json().get("routes", []))
            )
        except Exception as e:
            print("OSRM unavailable", type(e).__name__)
            raise SystemExit(1)
        finally:
            print("Round trip ms", round((time.perf_counter() - start) * 1000, 2))


asyncio.run(main())
