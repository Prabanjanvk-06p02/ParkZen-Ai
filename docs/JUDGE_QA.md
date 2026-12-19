# Twenty difficult judge questions

## Evidence and fairness

### 1. Did ParkFlow actually reduce congestion in Nagpur?

No field trial has taken place. In a seeded simulation 100 conventional vehicles crossed a market boundary and zero ParkFlow vehicles did. This counts exposure in a fictional network. It says nothing about actual vehicle counts, congestion duration or displacement onto neighbouring streets.

### 2. Have you designed a weak opponent?

The conventional strategy reaches the market first, chooses the shortest remaining walk and stops after five failed attempts. ParkFlow has advance inventory and virtual holds. That information advantage is part of the intervention. A stronger evaluation would also test destination-first routing with real-time availability and advance parking without load balancing.

### 3. Are the average trip times comparable if drivers fail?

Only partially. The reported means condition on 83 and 100 completions. We show unserved drivers first, include failed driving in vehicle kilometres and avoid treating rejected trips as saved time. A pilot should additionally report time to abandonment and completion within a common time limit.

### 4. What is your strongest counterexample?

With the same seed and heavy rain, the 250 m limit excludes every peripheral route. The conventional arm serves two drivers and ParkFlow serves none. The interface can offer direct travel when available, but the simulator intentionally reports failures to expose this trade-off.

### 5. Can you prove the animation is not producing the result?

Python generates the event timestamps, routes and outcomes before drawing. The two arms share the same arrival schedule. Automated checks compare complete traces across speeds, compare the final browser table at 1× and 10× and repeat the run after reset. Export JSON allows independent inspection.

## Routing and forecasting

### 6. What happens at a boundary or overlapping zone?

Polygon coverage includes the boundary and excludes hole interiors. A lot must clear every applicable destination zone at its centre, entrance and exit. Each road segment is clipped against the highest index first, removing covered portions before testing weaker zones. Repeated crossings count again.

### 7. Could a wall or railway invalidate a short walk?

Yes. We apply the limit to routed exit-to-door metres. The demo uses a synthetic graph. A live recommendation needs a pedestrian provider, and even a successful route cannot certify access, lighting or step-free travel. Surveyed connectors are a pilot requirement.

### 8. Where did the baseline search time come from?

The model uses 2, 5, 8 or 12 minutes by congestion severity plus a final walk. The API accepts zero or alternative estimates. The direct card and the separate retry simulation use distinct models. We would replace these priors with independently sampled search times by area and hour.

### 9. Is the confidence score a probability that I will park?

No. It decreases with the forecast horizon and age of inventory. The forecast averages recent unbooked flow with an occupancy prior, then bounds and floors the expected free spaces. We need held-out observations, absolute error by horizon and a false-availability rate before making predictive claims.

### 10. Why call this AI when much of it is deterministic?

The core is a graph search, heuristic forecast and transparent multi-criteria decision system. There is no trained traffic model in the demo. The optional computer vision adapter needs a separately supplied detector. The value proposition must stand on tested outcomes regardless of terminology.

## Operations and reliability

### 11. What happens if 100 drivers select the same lot?

A local burst against 24 free spaces returned 24 successful reservations and 76 conflicts. Each writer rechecks availability under a transaction lock. This tests one SQLite configuration. Distributed failover and sustained loads remain untested.

### 12. How do you prevent everyone getting the same first recommendation?

Held and reserved spaces reduce free capacity. Load, inbound demand and queue penalties lower a busy lot’s rank. Opt-in allocation re-scores under the write lock and distributed a separate 100-request burst across eight hubs. Read-only results can coincide, and manual choices are respected.

### 13. What if a driver never arrives or the facility closes?

A hold expires after the greater of 15 minutes and driving ETA plus five minutes. Expired claims stop reducing free inventory. A driver may accept an alternative. Replacement is transactional, so a failed switch preserves the earlier valid booking. A closure still needs operator communication.

### 14. What happens when a provider fails?

Keyless demo routing runs locally. Live mode tries configured providers with timeouts, rejects invalid routes and excludes estimated paths from parking recommendations. Loss of the local server prevents reliable booking. A cached map alone cannot authorize a hold.

### 15. Can you onboard every residential driveway?

No. The directory includes mapped records and fictional residential examples. A private listing requires consent, independently verified access and an agreement covering hours and enforcement. Unknown availability remains unknown. Satellite images do not establish ownership or occupancy.

### 16. How would you stop false occupancy reports?

The current demo checks a reported count against its own ledger. That is a consistency test, not independent verification. A pilot needs a responsible operator, timestamped reconciliations, exception review and suspension of stale facilities. Camera counts would require separate validation and consent.

## Deployment and adoption

### 17. What fails first at city scale?

Serialized inventory writes, whole-city reads and in-process notification state are likely bottlenecks. Measure lock waits, provider latency, cache hit rates and reconnect storms. Partition by region, query spatially, coordinate cross-hub locks in a stable order and test fault recovery before adding workers.

### 18. What driver data is retained?

Preferences use browser storage. A current trip is stored for the tab. SQL retains bookings, times and rewards. Walking routes may be cached. Online searches or directions can send coordinates to providers. A public deployment requires explicit retention rules, access controls, deletion tests and a privacy review.

### 19. Who pays if drivers have free navigation already?

An operator or district manager is the proposed buyer. The hypothesis is that reliable access and reduced gate friction justify a recurring facility fee. Test willingness to pay with a paid renewal, measured incremental contribution and staff workload. No paying customers are claimed.

### 20. What evidence would make you stop the pilot?

Pause for unsafe routes, unauthorized listings, irreconcilable bookings or worsening accessibility. Compare matched periods including streets outside the zone. If completion falls or traffic shifts to residential streets without a clear net benefit, revise the intervention before expanding.

