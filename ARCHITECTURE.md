# Technical architecture

## Follow one journey

1. React loads the city snapshot and the selected destination. A TanStack Query request posts coordinates, vehicle, time and walking preferences to /api/routes/compare. Leaflet renders the returned road geometry. The nearby directory and the recommendation list answer different questions. A mapped record may have no known capacity or booking rights.
2. FastAPI resolves the mode and role on the server. The interceptor finds all destination polygons, filters facilities, routes to entrances, routes walks from exits and evaluates arrival conditions. It returns score components, exclusions and signed time differences alongside the direct baseline.
3. The driver selects a specific facility. The API rechecks current inventory inside a transaction. An optional allocator can instead choose again under the lock. The normal driver action never silently substitutes a facility.
4. The database commits the booking and the WebSocket revision changes. Other tabs invalidate snapshots and fetch current values. A disconnect can delay the display. The SQL transaction remains authoritative.
5. On a closure the driver may approve an atomic replacement. A gate check-in moves the claim into occupancy. Checkout releases the space. Live gate transitions require an operator with permission.

## Data flow

```text
Driver / Operator / City admin            Impact simulator
       | HTTP + WebSocket                     | HTTP
       v                                      v
FastAPI role and mode checks ----------> Paired event engine
       |                                      |
       +-- Geometry, routing, forecast         +-- Seeded demand
       |   and ranking                        +-- Timed road edges
       +-- Transactional inventory            +-- Immutable traces
       |                                      |
       +----------- SQLAlchemy ---------------+
                         |
             SQLite demo / PostgreSQL target
```

The two simulation strategies consume a single generated arrival schedule. Each owns its own occupancy, holds and road loads. A priority queue advances drivers at edge exits and facility gates. The browser projects both traces onto the same network, caches static layers and samples a shared clock. Live counters interpolate recorded edges. The end-of-run summary is computed in Python. The simulator never writes operational bookings.

## Runtime boundaries
- frontend/src/core.ts keeps the Zustand preferences, HTTP helper, geolocation and language support together. Driver.tsx owns route selection and the navigation state machine. Map.tsx draws Leaflet layers and a vector tile canvas from the bundled street graph. Simulator.tsx and Console.tsx load on demand.
- backend/app/main.py defines the API boundary, request models, role gates, rate limiting, WebSocket invalidation and the expiry scheduler. db.py owns schema and seeding. inventory.py owns booking transitions. interceptor.py owns hard filters, forecast and ranking. routing.py owns A*, the provider adapters, cache and edge masks. simulation.py creates deterministic event traces.
- SQLite uses BEGIN IMMEDIATE and a process lock. PostgreSQL uses a transaction-scoped advisory lock. The database ledger is authoritative for both held and reserved capacity. Redis accelerates walking and weather lookups without changing inventory. Live and demo records have distinct scopes.
- A browser session retains an in-progress trip. Raw GPS history is never inserted into the SQL ledger. The local cache may retain route geometry for a walk. External direction queries send relevant trip points to the configured provider. Choose Offline demo to keep all routing local.

## Booking invariants
A new booking decrements current free capacity. Entry changes its status to parked before applying one occupancy increment in the same transaction. Exit is valid only from parked. A unique booking foreign key prevents a second points ledger entry. Anonymous operator exits cannot reduce occupied inventory below the checked-in count. Counts cannot exceed capacity after accounting for pending arrivals. On expiry, availability reads ignore the stale allocation immediately and the background task records the status transition.

## Failure handling
An unavailable route can remove a candidate. The local fallback is labelled as schematic. The browser shows a retry action for failed city or comparison queries. Query invalidation after reconnect refreshes the current snapshot. Comparison inputs are debounced and obsolete HTTP requests are cancelled. See docs/LIMITATIONS.md for remaining deployment dependencies.
