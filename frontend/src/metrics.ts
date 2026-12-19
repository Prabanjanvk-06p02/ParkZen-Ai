import type { Point } from "./core";
export type Config = {
  n: number;
  seed: number;
  traffic: number;
  capacity: number;
  temp: number;
  rain: boolean;
  road: boolean;
  closure: boolean;
  simultaneous: boolean;
  bikes: boolean;
  fuel: number;
  co2: number;
  idle: number;
  speed: number;
  facility?: number;
};
export const baseline: Config = {
  n: 100,
  seed: 2027,
  traffic: 1,
  capacity: 1,
  temp: 32,
  rain: false,
  road: false,
  closure: false,
  simultaneous: true,
  bikes: false,
  fuel: 0.08,
  co2: 2.31,
  idle: 0.7,
  speed: 2,
};
export type Leg = {
  start: number;
  end: number;
  points: Point[];
  walking: boolean;
  target?: number;
  times?: number[];
  lengths?: number[];
  delays?: number[];
  meters?: number;
  delay?: number;
};
export type Trace = {
  legs: Leg[];
  first_entry?: number;
  failures?: number[];
  search_intervals?: number[][];
  start: number;
  end: number;
  entered: boolean;
  done: boolean;
  walk: number;
  delay: number;
  km: number;
  failed: number;
  cost: number;
  search: number;
  rerouted: boolean;
  parked?: number;
  hub?: number;
};
export type Run = {
  run_id?: number;
  config: Config;
  zone?: any;
  names?: string[];
  walk_limit?: number;
  summary?: Record<
    Side,
    {
      completed: number;
      unserved: number;
      zone_entries: number;
      journey: number | null;
      km: number;
      delay: number;
    }
  >;
  traditional: Trace[];
  parkflow: Trace[];
  duration: number;
  lots: Point[];
  destination: Point;
  capacity: number[];
  initial: number[];
};
export type Side = "traditional" | "parkflow";
export function segmentIndex(times: number[], t: number) {
  let lo = 0,
    hi = times.length - 1;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (times[m] <= t) lo = m;
    else hi = m;
  }
  return lo;
}
export function inventory(r: Run, side: Side, t: number) {
  const occupied = [...r.initial],
    inbound = occupied.map(() => 0);
  for (const x of r[side]) {
    if (x.parked != null && x.parked <= t) occupied[x.hub!]++;
    else if (t >= x.start && t < x.end) {
      const j = x.legs.find((l) => l.start <= t && l.end > t)?.target;
      if (j != null && j >= 0) inbound[j]++;
    }
  }
  return { occupied, inbound };
}
export function compute(r: Run, side: "traditional" | "parkflow", t: number) {
  const traces = r[side],
    capacity = r.capacity.reduce((a, b) => a + b, 0);
  let success = 0,
    time = 0,
    km = 0,
    walk = 0,
    failed = 0,
    search = 0,
    cost = 0,
    entered = 0,
    queue = 0,
    attempts = 0,
    delay = 0,
    reroutes = 0;
  const counts = [...r.initial];
  for (const x of traces) {
    if (x.start > t) continue;
    if (x.parked !== undefined && x.parked <= t) {
      counts[x.hub!]++;
      walk +=
        x.walk *
        Math.min(
          1,
          Math.max(
            0,
            (t - x.legs.at(-1)!.start) /
              Math.max(0.001, x.end - x.legs.at(-1)!.start),
          ),
        );
    }
    if (x.end <= t) {
      km += x.km;
      delay += x.delay;
      search += x.search;
    } else {
      for (const leg of x.legs) {
        if (leg.walking || leg.start > t) continue;
        if (leg.times && leg.lengths && leg.delays && leg.end > t) {
          const k = segmentIndex(leg.times, t);
          const f = (t - leg.times[k]) / (leg.times[k + 1] - leg.times[k]);
          for (let j = 0; j <= k; j++) {
            km += (leg.lengths[j] * (j === k ? f : 1)) / 1000;
            delay += leg.delays[j] * (j === k ? f : 1);
          }
          if (leg.delays[k] > 0) queue++;
          continue;
        }
        const fraction = Math.min(
          1,
          (t - leg.start) / Math.max(0.001, leg.end - leg.start),
        );
        km += ((leg.meters || 0) * fraction) / 1000;
        delay += (leg.delay || 0) * fraction;
        if ((leg.delay || 0) > 0.5 && leg.end > t) queue++;
      }
      for (const [a, b] of x.search_intervals || [])
        search += Math.max(0, Math.min(t, b) - a);
    }
    if (x.entered && t >= (x.first_entry ?? x.end)) entered++;
    const count =
      x.failures?.filter((v) => v <= t).length ?? (t >= x.end ? x.failed : 0);
    if (count && x.rerouted) reroutes++;
    attempts += count;
    if (x.end > t) continue;
    if (x.done) {
      success++;
      time += x.end - x.start;
      cost += x.cost;
    } else failed++;
  }
  const fuel = km * r.config.fuel + (delay * r.config.idle) / 60;
  const end = t >= r.duration ? r.summary?.[side] : undefined;
  return {
    "Queue delay (min)": end?.delay ?? delay,
    "Journey (min)": end ? end.journey : success ? time / success : null,
    "Search (min / request)": search / traces.length,
    "Zone entries": end?.zone_entries ?? entered,
    "Vehicle km": end?.km ?? km,
    "Walked km": walk / 1000,
    "Utilisation (%)": (counts.reduce((a, b) => a + b, 0) * 100) / capacity,
    "Failed attempts": attempts,
    "Avg. cost (₹)": success ? cost / success : null,
    "Queued vehicles": queue,
    Rerouted: reroutes,
    "Success (%)": (100 * success) / traces.length,
    Completed: end?.completed ?? success,
    Unserved: end?.unserved ?? failed,
    Incomplete: traces.length - failed - success,
    "Fuel (L)": fuel,
    "CO₂ (kg)": fuel * r.config.co2,
  };
}
