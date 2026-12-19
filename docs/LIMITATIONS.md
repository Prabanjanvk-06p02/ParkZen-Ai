# Known limitations and pilot gates

**Decision** · Suitable for a supervised local hackathon demonstration. Real-driver routing and public reservations require additional validation.

| Evidence class | What can be stated |
| --- | --- |
| Measured software behaviour | An isolated local installation passed the recorded tests. SQLite burst results apply to that environment. |
| Simulation | Journey time, congestion exposure, availability, demand and emissions are generated or estimated. The dashboard assumes five minutes less cruising per reported zero-exposure check-in. That assumption is independent of the simulator. |
| Mapped records | A directory record supplies a possible location. It cannot confirm permission, vacancy or a safe entrance. |
| Unknowns | Real traffic change, safety, user adoption, willingness to pay, camera accuracy and production reliability remain open. |

## What the local build demonstrates
The driver map, conditional interception, forecast, hold and check-in ledger, operator changes, municipal controls, point awards and paired simulation use real calculations and persisted state. The inputs are fictional. A demo reset replaces the demo inventory for every open tab. The offline setting uses the same local API and requires no internet after installation.

## What remains to validate
- **Local geography.** The generated street grid, connectors, park shapes, landmark coordinates, entrances, zones and rules are illustrative. The demo is unsuitable for real driving. Arbitrary origin and destination pins snap to the street graph. Live map tiles require internet. Landmark search uses the included list and manual pins.
- **Traffic and legal rules.** Zone indices and rules come from the seed or an administrator. Labels carry no municipal authority. One-way lines and closures are simplified graph masks. No-parking rules constrain undesignated sites. Participating lots are treated as designated. Live providers have their own road data. No independent feed of street closures, seasonal restrictions, shade or accessible paths has been verified.
- **Inventory and forecasting.** The synthetic week and recent movement rates supply a baseline forecast. There is no trained city model. Demo occupancy changes through trips and operator controls. Dashboard demand is based on recorded activity, with at most 500 recent bookings. Anonymous movement overlays illustrate allocations, not GPS tracks. Dashboard impact is a scenario estimate. The rewards coupon has no monetary value.
- **Navigation.** GPS needs permission and a secure browser origin. Voice uses installed browser voices. The main actions have Hindi and Marathi variants. The rest of the UI is English. Live weather covers Nagpur. OSRM supplies basic driving when Mapbox is absent. The local walking fallback is schematic. Provider directions and accessible paths need field checks. A hold does not guarantee a physical space. For an operator-managed lot, staff enter the QR payload manually.
- **Simulator.** Results depend on the synthetic network, caps on retries, fleet assumptions and demand schedule. The judge fixture stays fixed when operator inventory changes. Journey time conditions on success. Compare failures and distances with time, especially under overload. The browser plays both timelines together. The maps share a camera. Browser controls update the process-local playback clock for a stored run. The preview does not store a run. Network latency can cause clock drift. The simulator is a separate event model with no physical queue spillback, departures or mixed fleets.
- **Persistence and security.** Local demo has three shared role identities. Production requires live accounts, pre-provisioned roles, independent listing checks and a trusted deployment. The SQL ledger is canonical. Several extension tables in the initial schema are reserved for future snapshot pipelines. Preferences live in the browser. Current simulation state and notification versions are process-local. Wider rollout needs pub/sub, bounded retention, abuse controls and an independent security review.
- **Integrations.** PostgreSQL/PostGIS, Redis, Docker, Render, Vercel, live provider credentials, sustained provider performance and real ParkVision detection were not validated on this machine. The camera adapter requires an appropriate model and careful calibration. No footage, model or credentials are bundled.

## Operational caveats

The keyless walkthrough ran in desktop Edge with simulated viewports. Physical phone performance, outdoor GPS accuracy and background operation were not measured. A local server is required even in Offline demo. Same-origin demo tabs refresh after a profile reset. Other devices and profiles should refresh manually. A shared demo account supports one active booking per vehicle class. Use separate test environments for independent presenters.

The local rewards ledger records demonstration actions. A zero-exposure flag is not proof of avoided emissions. Capacity, discounts, prices and operator revenue are illustrative. No real payments or access rights are issued.

## Future pilot
Survey entrances and accessible walking corridors. Collect aggregate occupancy and legal search times with consent. Calibrate prediction and delay parameters on separate time periods. Compare matched days and report unserved demand, medians and confidence intervals. Add operator enrollment checks, audited municipal sources, persistent multi-user notifications and multilingual route narration before field deployment.
