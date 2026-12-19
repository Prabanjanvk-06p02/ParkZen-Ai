# Scalability and deployment plan

## Release stages

| Stage | Architecture and action | Evidence required before advancing |
| --- | --- | --- |
| Junction | One laptop, SQLite, one API process, local schematic and synthetic inventory | Repeatable reset, matching traces, no key dependency and a successful rehearsal |
| Staffed pilot | Single managed API instance behind TLS, managed PostgreSQL, private backups and optional Redis | Verified sites, supervised check-in, lawful routes, working restore and access reviews |
| Multiple districts | Shared notification channel, distributed rate limits, shared replay storage, multiple stateless API workers and spatial filtering | Sustained load and failure tests including duplicate writes, reconnects and provider degradation |
| Regional service | Partition by region, isolate analytics and simulation queues, add read replicas for reporting and regional incident ownership | Latency and availability targets met during failover, capacity invariants preserved, costs and support load reviewed |

## What to change before scaling

The demo serializes all writers. A larger deployment should lock the affected inventory rows and the booking owner in a stable order. Lock both facilities during replacement. Add idempotency keys with request fingerprints, database uniqueness constraints for active claims and a transactional outbox for post-commit notifications. Test retries after timeouts and process restarts. Never sell capacity from a lagging replica.

Use PostGIS bounding-box queries before geometric checks. The existing indexes alone do not accelerate the current full-city Python scans. Cache walking routes by network and restriction version, limit provider concurrency and isolate simulation CPU from booking traffic. Publish small revision messages by district and refresh only relevant snapshots. Migrate the process-local replay clock before allowing multiple workers.

## Acceptance and rollback

Proposed pilot targets are zero oversold spaces, p95 below one second for a manual hold and below four seconds for a comparison under the agreed pilot load. Set the traffic envelope from measured gate demand. The existing local burst is not proof of those targets. Exercise 15-minute steady loads, a fivefold arrival burst, a stalled routing service, database failover and Redis loss. Inspect tail latency, conflicts, lock waits, count age, missed notifications, entitlement failures and unserved trips.

Use separate staging and production credentials. Restore a backup into staging, migrate, run smoke checks, then deploy a small canary. On incorrect stock or unsafe guidance, suspend new holds, keep access to existing booking records, notify staff and reconcile gate counts. Roll back the application to a schema-compatible release and recheck active claims before reopening. Assign an operator and technical on-call owner for every staffed period.

## Deployment runbook
## Local
The default process binds only to 127.0.0.1. Keep demo on a trusted machine. Copy .env.example to .env only for custom settings. Values in the process environment take precedence. Never put secrets in frontend variables.

## Docker Compose
Install Docker with Compose, set POSTGRES_PASSWORD to a random URL-safe password in .env and run `docker compose up --build`. The web port is 5177, so stop the development server first. Compose starts PostgreSQL/PostGIS, Redis, FastAPI and Nginx. The Docker image defaults to production with no demo accounts. An initial migration needs permission to enable PostGIS. The root and frontend Dockerfiles use the repository root as context.

Register live users, then grant roles from a trusted administrative shell.

```sh
docker compose exec api python -m scripts.grant_role person@example.org operator
docker compose exec api python -m scripts.grant_role admin@example.org admin
```

Sign in again. Operators add facilities and edit their inventory. Before verifying a listing, check its entrances, walking exit, hours, eligibility and operator authority independently. Administrators create congestion polygons. Unverified restrictions are planning inputs only.

## Separate hosts
Use render.yaml as a backend blueprint with APP_ENV=production, a postgresql+psycopg URL, a PostGIS-enabled managed database and explicit frontend CORS_ORIGINS. Set REDIS_URL if available. MAPBOX_TOKEN stays on the server. On Vercel use the project root and set VITE_API_URL to the HTTPS API origin without a trailing slash. Allow WebSocket upgrades. vercel.json selects the Vite output directory and client routing. Verify health, OpenAPI, sign-in, operator access and HTTPS GPS permission after release.

Use one API worker for the in-process notification revision, limiter and simulation playback state. Add shared pub/sub, shared rate limiting, managed secret storage, TLS, backups, retention jobs and audit review before public use. Redis is optional route caching. Booking capacity always uses the transactional database. The initial Alembic revision creates the SQLAlchemy schema. Generate explicit follow-up migrations for schema changes.

Live directions prefer Mapbox traffic driving and walking when configured. Without a key, driving tries OSRM. Open-Meteo provides weather. Provider outages fall back to a labelled local schematic or an estimated temperature. Do not use these fallbacks for on-road decisions. Provision appropriate tile and routing service capacity for public use.

Docker, hosted deployments, provider quotas, PostgreSQL and Redis require deployment-environment validation.

Live recommendations need Mapbox walking or OSRM_FOOT_URL set to a dedicated pedestrian router prefix including /route/v1/foot. Verify the server actually uses pedestrian data. A driving-only service cannot provide walking authorization. Estimated paths are excluded from live recommendations.
