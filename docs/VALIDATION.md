# Validation record
Local environment used Node 22.20.0, npm 10.9.3, Python 3.11.9 and headless Microsoft Edge on Windows. The development URL was http://127.0.0.1:5177/. The clean SQLite migration, fixture load, FastAPI startup and OpenAPI generation succeeded.

| Check | Result |
| --- | --- |
| Pytest backend | 65 passed, 0 failed |
| Vitest client metrics | 6 passed, 0 failed |
| Playwright Edge | 13 passed, 0 failed |
| TypeScript, frontend ESLint, Vite build | Passed |
| Optional bay polygon matching | Passed on a synthetic box |

Edge covered the desktop driver flow, manual search, routing comparison, holding a space, losing the facility, accepting an alternative, check-in, walking, return, checkout, profile points, simulator controls, JSON download, operator updates in another tab, admin editing and reset, weather with zero candidates, 390 × 844 mobile, denied geolocation and offline requests. The driver workflow monitored console errors. No external request was detected in the offline phone test.

The visual review used Edge with an isolated SQLite database and the compiled production frontend. Driver layout checks cover 1920×1080, 1440×900, 1366×768, 1024×768, 768×1024, 430×932, 390×844, 360×740 and 320×568. They check marker separation, viewport overflow, CTA visibility, motion settings, vehicle switching, bottom sheet positions and theme switching. Separate cases cover service failure and recovery, satellite imagery and neighbourhood parking. These are browser viewport tests, not physical device tests. The Windows test host logged occasional socket resets as clients disconnected. All browser cases completed successfully.

Backend coverage includes edge and boundary geography, closed and incompatible hubs, no inventory, exposure, weather, component bounds, forecasts, cache hits, provider failure, WebSocket revision delivery, single-use check-in, expiry, overbooking, live permissions and deterministic replay. A rain test verifies the model can favor traditional parking.

## Readiness decision

**Go for the local demonstration.** The isolated QA process ran an Alembic migration against a fresh temporary SQLite database, cleared the provider configuration, served the production build on loopback and ran the full browser suite. The dedicated keyless walkthrough blocked external browser requests, disabled service workers, recorded uncaught errors, console errors and unsuccessful HTTP responses and found none. It opened the driver, admin, operator, simulator and sign-in screens, exercised all six admin map layers with a hold in flight and returned to demo. Optional satellite imagery was tested in a separate online case.

The two reset cycles compared complete paired traces and summaries, checked empty history and simulation state, verified the other tab returned to preview and confirmed 24 available spaces. Separate tests cover live simulation isolation, facility creation and edits, invalid URLs, occupancy updates and recovery. Known Windows socket disconnect messages occurred in the test host on tab shutdown. No assertion failed.

The audit corrected missing coordinates on admin route overlays, utilisation colours based on raw vacancies, modelled emissions inferred from lot names, stale shared demo tabs, cross-mode replay resets, automatic online tile requests during local search, stale booking recovery and operator forecast readability. The browser runner is available as python -m scripts.qa after the build. To include satellite imagery use python -m scripts.qa --grep ".*".

**Hold public deployment.** There is no verification of live supply, outdoor routing, population-level impact, paid adoption or sustained multi-worker behaviour. The project was tested with installed dependencies. A complete cold package download and hosted infrastructure rollout were not part of this run.

## Reproduce the interceptor audit

From the project root run the following commands in separate processes with dependencies installed.

```sh
python -m pytest -q backend/tests
npm run lint
npm test
npm run build
python -m scripts.benchmark
python -m scripts.benchmark_requests
```

The benchmarks create temporary SQLite databases. [Model and complexity](ALGORITHM.md) explains why these results will change with inventory, profile, geography and demand.

## Concurrent parking requests

One Windows run on the local demo fixture. The HTTPX ASGI transport sends 100 requests released at a single asyncio barrier per scenario. Both runs use the same initial inventory, each with 100 distinct synthetic drivers. The driver identity dependency is overridden. Validation, middleware, route calculations where applicable, application locking, SQL transactions and response serialization are included. There is no network, real authentication, external routing or PostgreSQL in these measurements. These are concurrent requests to one process. CPU work and the writer lock can serialize them.

| Operation | Accepted | HTTP 409 | p50 ms | p95 ms | p99 ms | Last response ms | Requests/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Reserve at hub 1 with 24 free | 24 | 76 | 246.58 | 323.50 | 332.19 | 334.67 | 298.80 |
| Plan and allocate across eligible hubs | 100 | 0 | 1360.77 | 2103.88 | 2175.24 | 2191.97 | 45.62 |

Times measure from barrier release to each response, using nearest-rank percentiles. Throughput includes conflicts. The first wave filled exactly the 24 free spaces. Automatic allocation used hubs 1–8 with 16, 15, 9, 12, 6, 11, 13 and 18 holds respectively. The script asserts unique codes and owners, matching committed codes, per-hub incoming totals and capacity bounds. Zero overbookings occurred in these runs. Distribution depends on the profile and the demand penalties. This is a burst measurement, not sustained throughput or a guarantee of acceptance.

A separate 100-thread barrier test using direct inventory writes accepted 24 holds in 277.92 ms including pool creation. A cold comparison including the city read took 23.99 ms. The median of 30 warmed comparisons was 7.10 ms. The paired simulator took 293.68 ms for 100 vehicles and 364.22 ms for 500 in the same process with shared route caches. Simulation time excludes browser rendering and HTTP.

## Simulation sensitivity

Seed 2027, simultaneous cars, 32 °C, dry, default capacity and traffic. These simulated trips use a separate strategy from the API allocation benchmark.

| Requests | Strategy | Completed | Exposed to congestion | Mean completed journey, min | Vehicle km, all attempts |
| ---: | --- | ---: | ---: | ---: | ---: |
| 100 | Traditional | 83 | 100 | 35.68 | 353.74 |
| 100 | ParkFlow | 100 | 0 | 13.89 | 112.42 |
| 500 | Traditional | 83 | 500 | 35.17 | 2119.21 |
| 500 | ParkFlow | 190 | 1 | 14.16 | 212.68 |

The synthetic traditional strategy drives into the market first and stops after five failures. The alternative can reject a trip before any driving. This makes total distance and exposure highly sensitive to failed trips. The model cannot demonstrate real-world congestion reduction. Neither the direct parking assumptions nor the confidence score have been validated against observed driver outcomes. Provider recovery was tested with simulated timeouts, invalid responses, no-route replies and a mock pedestrian router. Live provider performance and pedestrian access were not verified.

## Junction 2027 replay checks

The production build passed 13 Edge cases in about 1.1 minutes. The Junction scenario checked initial preview, pause, speed, scrubbing, linked zoom, JSON content, comparison at 1× and 10×, each intervention and presentation view. Both maps were in the viewport at 1440 × 900, 390 × 844 and 320 × 568. The short 1.5-second headless browser sample observed 40.4 animation callbacks/s with 100 vehicles. This measures callback scheduling during playback, not GPU frame presentation or physical phone performance.

Backend tests verify identical starting coordinates and times, road graph membership of every driven and walked segment, monotonic vertex times, chronological queue delay per edge, capacity limits, closure behaviour, walking limits and immutable results across replay speeds. With default seed and 100 simultaneous arrivals, halving capacity produced 40 traditional and 96 ParkFlow completions. With heavy rain alone the outcome was 2 and 0. The simulation can reject drivers before travel and the relative benefit depends on the scenario.
