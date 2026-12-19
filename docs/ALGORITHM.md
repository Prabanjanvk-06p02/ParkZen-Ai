# Anti-Congestion Interceptor audit

See [measurements and reproduction](VALIDATION.md). The implemented model is a decision aid. All rates, speed assumptions, cutoffs and weights below are tunable modelling assumptions without field calibration. A synthetic result cannot establish a real traffic benefit.

## 1. Destination geometry

API pairs are latitude then longitude. GeoJSON reverses that order. Shapely covers includes outer edges, vertices and hole boundaries but excludes hole interiors. All zones covering the destination participate. The highest index determines the displayed severity, with lowest ID breaking ties. Default thresholds 30, 55 and 80 are inclusive. Geometry operations use straight segments in local longitude and latitude coordinates. Distances use haversine with a 6,371 km sphere. This is intended for city scale, without antimeridian support or survey precision.

## 2. Peripheral eligibility

Check the centre, entrance and pedestrian exit against every destination zone. A touch disqualifies the lot. Without a destination zone, nearby lots are still eligible. This is a point test, so a large footprint may still overlap. Require a positive vehicle capacity, open facility, current inventory, projected inventory, live verification when applicable and accessible parking when requested. An authenticated active hold retains access to its own space even if public inventory is zero. Gate rules and opening hours use estimated arrival. Date ranges are inclusive and overnight hour windows wrap midnight. Demo uses the week beginning Monday 4 January 2027. Live uses India time.

## 3. Walking routes

Exit-to-destination haversine distance is only an early rejection test. Compare unrounded routed metres against the inclusive limit. Local A* minimises physical length, including end connectors, without a street-class bias. Beyond 180 m from the demo graph, walking uses an estimated 90 m grid and driving uses an estimated orthogonal connector. These do not establish a real path. Walk speed is 76 m/min. Accessibility filters facility metadata and cannot certify kerbs or footpaths.

Live requires a successful driving and pedestrian route. Mapbox walking or a configured pedestrian OSRM service supplies route length and duration. Provider snap gaps are charged at local speeds and rejected above 35 m at either walking endpoint or 100 m for driving. Check finite coordinates, duration and length, including a 1% plus 2 m geometry tolerance. Snap connectors cannot prove physical access.

## 4. Congestion exposure

Clip every traversed segment against polygons in decreasing severity. Remove covered pieces before handling the next zone. Physical exposure E sums in-zone metres. Weighted exposure B sums length × maximum covering index / 100. This counts repeated traversals, partial crossings and travel along an edge. A single tangency contributes zero. Local driving minutes equal (distance + B × 100/24) / 190. A* uses the same cost with a straight-line lower bound. Live durations already come from the provider, so the model adds no extra congestion minutes. Basic OSRM times may omit current traffic. Exposure remains an explicit ranking preference.

## 5. Direct comparison

Direct seconds = drive seconds to destination + 60 × (search + final walk). Search defaults to 2, 5, 8 or 12 minutes as severity increases, or 2 outside zones. Final walk defaults to 2 inside and 1 outside. Both inputs accept overrides including zero. These are legal parking assumptions with no guarantee of a reachable space. The baseline is not an observed parking search.

Intercepted seconds = drive to entrance + 60 × queue minutes + walk from exit. Compare exact seconds with the profile's first option. Positive savings favour parking. Negative and zero outcomes are preserved. The display subtracts individually ceiling-rounded journey minutes, so a sub-minute difference can show equal rounded totals. Missing or schematic live baselines yield null savings.

## 6. Forecast

Let C be capacity, U occupied, H active reservations plus holds and F = max(0, C − U − H). Use the last 15 minutes of positive unbooked and negative occupancy deltas divided by 15 for entry and exit rates e and x. Check-ins converting a booking are excluded from e. Let p be synthetic hourly utilisation at arrival in demo, otherwise U/C. For t minutes to arrival use

- A = t × (0.002 p C + e) / 2 × (1 + 0.5 event + 0.2 rain)
- D = min(U, t × (0.0015 U + x) / 2)
- Expected free = clamp(F − A + D, 0, C − H), zero when closed.
- Predicted slots = floor(expected free), before rounding the reported expectation to four decimals. A small expected net arrival can conservatively exclude the last space.
- Confidence score = rounded clamp(source confidence − 0.4 t − min(50, age in seconds / 300), 0, 100). This is a heuristic score, not a probability.

The model assumes constant short-horizon rates, no release of incoming holds and a prior equal in weight to observations. Batch corrections to occupancy can look like arrivals. Forecast departures never authorize overbooking.

## 7. Scoring

Clamp each component to 0–100 and round to hundredths. T is journey minutes, P predicted slots, L walking metres and W permitted metres.

| Component | Default weight | Formula |
| --- | ---: | --- |
| Time | 30 | 100 − 2.5 T |
| Availability | 20 | 200 P / C |
| Traffic | 15 | 100 − B / 4 |
| Comfort | 15 | 100 − 70 L/W − 10 rain − 5 heat − 12 uncovered when requested − 5 night |
| Cost | 10 | 100 − 2 × hourly INR |
| Reliability | 10 | Confidence score |

Night is before 06:00 or from 20:00. Heat means above 38 °C. Use the sum of weighted components divided by total weight, subtract penalties below and clamp again. Weights must be finite, nonnegative and have positive sum. Balanced ties use lower seconds, greater P then lower ID. Other profiles prioritise seconds, price, physical exposure or walking length and preserve balanced order on ties. Fastest refers to feasible parking options. Exposure and load affect multiple components deliberately.

## 8. Reservations

Writes serialize using a process lock and SQLite BEGIN IMMEDIATE or a PostgreSQL transaction advisory lock. All writers must follow this convention. Recheck open hours, access and actual capacity under lock. For each mode, owner and vehicle class only one held, reserved or parked session is allowed. The current schema lacks a per-vehicle identifier. Lifetime in minutes is max(15, drive ETA + 5). Expiry removes the capacity claim. Check-in converts the claim to occupancy within one transaction. Checkout releases occupancy. Replacement cancels the prior booking only within the successful transaction. Failed replacements roll back. Reads and recommendations can become stale. A global writer lock limits throughput.

## 9. Load balancing

Utilisation is 100 × (C − min(F, P)) / C. Deduct 0 below 70%, 7 from 70%, 18 from 85% through 95%, and 40 above 95%. Also deduct min(15, 50 H/C), 2 × max(0, queue − 2), max(0, L − 500)/60 and min(10, B/100).

Manual bookings never silently change lots. Opt-in allocation routes outside the lock, then checks settings, zones, rules, geometry and restrictions, refreshes occupancy and rescoring, and commits one feasible hold under lock. Changed inputs or exhausted candidates can produce a 409. New candidates require replanning. Identical read-only comparisons can still recommend the same lot. Special profiles may concentrate load.

## 10. Weather

W is the minimum of the requested limit, the weather limit and applicable preferences. Weather gives 800 m below 30 °C, 600 m at 30–38 °C, 350 m above 38 °C and 250 m in heavy rain. Short walk limits to 300 m, elderly or luggage to 400 m and children to 500 m. Live weather uses a Nagpur reading, rain threshold 5, cached for 30 minutes. Failure gives an estimated dry 32 °C. Local variation and safety are unmodelled.

## 11. Rerouting

Refresh from current position, inventory revisions and periodic live route queries. Check remaining geometry against active restrictions and compare alternative seconds with the refreshed held journey. A four-minute improvement or delay triggers a prompt. Conditions, closure and expiry can also trigger prompts. Noncritical prompts can be dismissed for a minute. A same-lot detour retains the code. Switching lots uses atomic replacement. Rules are sampled at departure, gate arrival and walk start, without continuous time-dependent routing. Nearest-vertex progress may be ambiguous on loops.

## 12. Recovery

Live driving tries Mapbox then OSRM. Walking requires a pedestrian provider. Explicit NoRoute or NoSegment stops the leg. Timeout or invalid responses permit fallback. Individual routing calls have a 3.5 s limit. Matrix failure preserves proximity order. Live batches contain four lots and stop after at least three options, twelve attempts or an 18 s planning budget. Completed batches survive a timeout. Shortlisting can miss a better choice. Walking cache keys include endpoints, network, provider mode, access and restrictions. TTL is 30 minutes with process memory fallback if Redis fails. Schematic routes cannot qualify a live recommendation.

## Computational cost

For H hubs, Z zones, R active rules, K routed candidates, S polyline segments and graph V vertices and E edges, filtering and sorting take O(HZ + H log H) geometry checks and comparisons. Uncached nearest-node lookup is O(V). Building each rule mask scans the graph. A* costs O((V + E) log V) on this sparse graph plus clipping, with O(V + E) storage and a 16,000 discovered-node guard. Each uncached driving edge or polyline segment can require Z polygon clips and R rule checks. Geometry work also depends on polygon vertices and intersection fragments. Ranking is O(K log K). Snapshot work scales with hubs, booking and history scans. Serialized allocation repeats inventory reads and ranking for each writer. Caches trade bounded entry counts for speed. External I/O and lock contention can dominate.

## Traffic experiment
A seeded event heap orders requests and parking attempts. Both arms share the same start locations, initial counts, closures, weather and vehicle class. A directed edge incurs rising delay beyond six entries in a model minute. Traditional traffic drives to the market, searches and retries after two minutes, up to five failures. The interceptor ranks peripheral lots by drive, walk, queue, a quartic utilisation cost and approach exposure. It holds capacity while driving. A closure at minute four forces reassignment on arrival. These homogeneous requests do not model departures, mixed fleets or hold timeouts during one experiment.

The event heap advances one directed road segment at a time. Equal timestamps use the driver index as a deterministic tie breaker. Let L be segment metres, Z clipped metres inside the market, T the traffic multiplier and N earlier entries onto that directed edge in the same integer minute. Segment duration in minutes is

    ((1 + 0.12 T) L + 1.58 T Z) / 200 × weather + 0.035 T max(0, N − 5)

Weather is 1.25 during heavy rain and 1 otherwise. Time advances linearly within each segment. The model records the first boundary crossing using the clipped fraction of the segment. The strategy selects its route with the local cost model described above before realised delays are known. The traditional model searches for one minute at the destination, then minimises walk distance. The ParkFlow model minimises estimated drive minutes + walk minutes + gate queue + 20 × ((occupied + held) / capacity)⁴ + exposed metres / 60. Neither strategy can revisit a failed lot. Capacity scaling rounds initial occupancy and capacity separately by the same factor. A facility closure prevents new arrivals from minute four and keeps earlier parked vehicles. Walking uses 76 m/min.

For N requests and S traversed segments, chronological processing costs O((S + N) log N) for a fixed maximum retry count, in addition to candidate pathfinding. The timeline and load bins occupy O(S + N) space. Per vehicle, the renderer finds the active leg and binary searches its edge timestamps. Canvas projections and peak demand are precomputed on resize or manual zoom. The browser shares a monotonic playback clock and samples statistics at most eight times per second during normal playback.

The timeline stores individual legs. The renderer samples the trace at an independent rate. Failed drivers remain in the denominator of success rates. Journey and cost averages condition on completed trips. Fuel = distance × L/km + traffic delay hours × L/h. CO₂ = fuel × kg/L. No fleet calibration is implied. Heavy rain can favor a close central lot when no peripheral option fits.
