import { describe, it, expect } from "vitest";
import {
  baseline,
  compute,
  inventory,
  segmentIndex,
  type Run,
} from "./metrics";
const r: Run = {
  duration: 10,
  config: baseline,
  initial: [1],
  capacity: [4],
  destination: [0, 0],
  lots: [[1, 1]],
  traditional: [],
  parkflow: [
    {
      start: 0,
      end: 10,
      parked: 5,
      hub: 0,
      km: 1,
      search: 2,
      walk: 300,
      cost: 20,
      delay: 0,
      entered: false,
      failed: 0,
      done: true,
      rerouted: false,
      legs: [
        {
          start: 6,
          end: 10,
          points: [
            [0, 0],
            [1, 1],
          ],
          walking: true,
        },
      ],
    },
  ],
};
describe("simulation timeline", () => {
  it("counts incomplete trips", () =>
    expect(compute(r, "parkflow", 3).Incomplete).toBe(1));
  it("never counts incomplete trips as successes", () =>
    expect(compute(r, "parkflow", 3)["Journey (min)"]).toBeNull());
  it("counts occupancy on parking", () =>
    expect(compute(r, "parkflow", 5)["Utilisation (%)"]).toBe(50));
  it("computes fuel and emissions", () =>
    expect(compute(r, "parkflow", 10)["CO₂ (kg)"]).toBeCloseTo(0.1848));
  it("distinguishes unserved", () =>
    expect(
      compute(
        { ...r, traditional: [{ ...r.parkflow[0], done: false }] },
        "traditional",
        10,
      ).Unserved,
    ).toBe(1));
});
it("uses engine times for unequal edge speeds and counts the active delay only", () => {
  const leg = {
    start: 0,
    end: 5,
    times: [0, 4, 5],
    delays: [1, 0],
    lengths: [50, 50],
    walking: false,
    target: 0,
    meters: 100,
    points: [
      [0, 0],
      [0, 1],
      [0, 2],
    ] as [number, number][],
  };
  const run = {
    ...r,
    parkflow: [{ ...r.parkflow[0], legs: [leg, ...r.parkflow[0].legs] }],
  };
  expect(segmentIndex(leg.times, 4)).toBe(1);
  expect(compute(run, "parkflow", 2)["Vehicle km"]).toBeCloseTo(0.025);
  expect(compute(run, "parkflow", 2)["Queued vehicles"]).toBe(1);
  expect(compute(run, "parkflow", 4.5)["Queued vehicles"]).toBe(0);
  expect(compute(run, "parkflow", 4.5)["Queue delay (min)"]).toBe(1);
  expect(inventory(run, "parkflow", 3)).toEqual({
    occupied: [1],
    inbound: [1],
  });
  expect(inventory(run, "parkflow", 5)).toEqual({
    occupied: [2],
    inbound: [0],
  });
});
