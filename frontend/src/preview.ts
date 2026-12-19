import lots from "../../data/parking_hubs.json";
import type { Hub, Point } from "./core";

// Read-only examples. Negative IDs never identify a server-side parking hub.
export function previewHubs([lat, lon]: Point, vehicle: "car" | "bike"): Hub[] {
  if (lat < 21 || lat > 21.29 || lon < 78.93 || lon > 79.25) return [];
  const examples: Hub[] = lots.map((lot) => {
    const occupied = vehicle === "bike" ? lot.bikes : lot.used;
    return {
      ...lot,
      id: -lot.id,
      point: lot.point as Point,
      occupied,
      available: lot.closed ? 0 : Math.max(0, lot[vehicle] - occupied),
    };
  });
  // As in the local demo, add a neighbourhood grid around the destination.
  // Stable cell identifiers keep sample occupancy consistent as the pin moves.
  const x = Math.round(((lon - 79) * 103850) / 340);
  const y = Math.round(((lat - 21) * 111200) / 340);
  for (let i = x - 3; i <= x + 3; i++) {
    for (let j = y - 3; j <= y + 3; j++) {
      const point: Point = [21 + (j * 340) / 111200, 79 + (i * 340) / 103850];
      if (
        Math.hypot((point[0] - lat) * 111200, (point[1] - lon) * 103850) > 1010
      )
        continue;
      const cell = (i + 50) * 1000 + j;
      const residential = (i + j) % 3 !== 0;
      const seed = Math.imul(cell, 2654435761) >>> 0;
      const car = residential ? 2 + (seed % 5) : 10 + (seed % 26);
      const bike = car * 2;
      const capacity = vehicle === "bike" ? bike : car;
      const occupied = (seed >>> 8) % (capacity + 1);
      examples.push({
        id: -cell,
        name: (residential ? "Home bay " : "Community lot ") + cell,
        area: "Nagpur",
        point,
        residential,
        car,
        bike,
        occupied,
        available: capacity - occupied,
        price: 10 + ((seed >>> 16) % 3) * 5,
        closed: false,
        queue: 0,
      });
    }
  }
  return examples.map((h) => ({
    ...h,
    name: "Demo · " + h.name,
    preview: true,
  }));
}
