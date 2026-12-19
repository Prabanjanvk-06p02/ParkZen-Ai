# API guide

Open [Swagger UI](http://127.0.0.1:8177/docs) or [OpenAPI JSON](http://127.0.0.1:8177/openapi.json) for complete request schemas and validation. The development proxy exposes the same paths on port 5177.

## Example
Send a POST to /api/interceptor/recommend with JSON below. Demo needs no headers.

```json
{"origin":[21.136559,79.072953],"destination":[21.1435,79.084],"vehicle":"car","profile":"Balanced","temp":32,"rain":false,"limit":800,"day":5,"hour":18}
```

The result includes the zone, legal direct estimate, ordered options, walking ceiling and computation milliseconds. Option fields include hub, drive, walk, forecast, total, score, parts, penalty and saved minutes. Times are minutes, costs are INR per hour, distances are metres, and coordinate arrays are latitude then longitude except GeoJSON. Timestamps are UTC Unix seconds.

| Action | Endpoint |
| --- | --- |
| Check configuration | GET /api/health |
| Register or log in | POST /api/auth/register or /api/auth/login |
| Identity and rewards | GET /api/auth/me and /api/profile |
| City inventory | GET /api/city?vehicle=car |
| Nearby lots | GET /api/parking/nearby?lat=21.1435&lng=79.084&radius=1200 |
| Lot detail or projections | GET /api/parking/{id}, /availability or /prediction |
| Destination and trip | POST /api/interceptor/check, /api/interceptor/recommend or /api/routes/compare |
| Individual route | POST /api/routes/driving or /api/routes/walking |
| Create allocation | POST /api/holds or /api/reservations with hub, vehicle and eta |
| Inspect or release | GET /api/reservations/{code} or DELETE /api/holds/{code} |
| Change state | POST /api/reservations/{code}/cancel, /check-in or /check-out |
| Operator | GET /api/operator/dashboard, POST /api/parking, POST /api/operator/entry or /exit, PATCH /api/operator/parking/{id} |
| City | GET /api/admin/analytics, POST /api/admin/zones or /rules, PATCH the same paths with /{id} |
| Configure | PATCH /api/admin/algorithm-settings |
| Environment | GET /api/weather, /api/congestion/zones and /api/traffic/rules |
| Simulation | POST /api/simulation/start with a Config body, POST /api/simulation/pause, /resume or /reset |
| Retrieve traces | GET /api/simulation/metrics or /api/simulation/export |
| Reset local demo | POST /api/demo/reset |

Local demo accepts X-Role of driver, operator or admin. Never expose this mode publicly. For live requests set X-Mode to live and Authorization to Bearer followed by the session token. Registration accepts email and password, with a minimum of ten characters, and always assigns driver. Live roles are provisioned from a trusted shell. A booking code alone grants no live check-in permission.

Parking and navigation WebSockets at /ws/parking and /ws/navigation emit revision and server clock notifications. Re-read the relevant authorised resources after changes. /ws/simulation provides a server clock. The browser animates immutable traces independently and derives live counters from the same events as the engine summary. A conflict returns 409, malformed fields 422, rejected permissions 403 and missing sessions 401.

## Interceptor additions

POST /api/interceptor/allocate accepts the comparison body without a booking code and returns booking and option. This explicitly requests a parking hold even if driving direct is faster. Ordinary holds and reservations keep the selected lot. Pass replace_code to switch an existing booking, eta in minutes, and optional demo day and hour.

Compare accepts baseline_search and baseline_walk (0–120 minutes), booking_code for the driver's current hold and current_path (up to 5,000 remaining coordinate pairs). Responses add zone_ids, faster, rejected counts after initial filtering, degraded, held_route and path_blocked. Options include seconds, saved_seconds, weights and penalties. A missing reliable baseline means both savings values are null. Routes include distance_m, seconds, exposure and weighted_exposure in metres and an estimated flag. See [model details](ALGORITHM.md).

## Junction replay

GET /api/simulation/preview calculates the default demonstration without storing a run. POST /api/simulation/start stores a paired run and returns origin, start, ordered legs, per-vertex times, per-edge lengths and delays for driving, target hub indices, lot names and final summary statistics. The facility field uses zero-based indices 0 through 8. A target of −1 indicates the market. POST /api/simulation/playback accepts run_id, minute, speed and playing to synchronise the server clock after browser controls. It ignores obsolete run IDs. Scrubbing changes the replay position only. The JSON download contains the current comparison and both final metric sets.
