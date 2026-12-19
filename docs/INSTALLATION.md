# Final installation and rehearsal guide

## Windows quick start

The verified workstation used Windows, Node.js 22.20.0, npm 10.9.3, Python 3.11.9 and Microsoft Edge. Use a writable directory. Extract the source ZIP and open PowerShell inside **parkflow-ai**, beside package.json and alembic.ini.

```powershell
node --version
npm.cmd --version
python --version
npm.cmd run dev
```

Use Python 3.11 and Node 22 for the closest match. The first setup needs internet for missing packages. The launcher checks Node dependencies, uses an existing Python environment or creates .venv when needed, applies Alembic migrations and starts the local API and frontend. Keep the terminal open. Ctrl+C stops the launcher.

Open [Driver map](http://127.0.0.1:5177/), [Impact simulator](http://127.0.0.1:5177/simulator), [Operator](http://127.0.0.1:5177/operator) or [City admin](http://127.0.0.1:5177/admin). The [health endpoint](http://127.0.0.1:5177/api/health) should return ok and demo set to true. The default demonstration needs no sign-in, API key, Docker, Redis or camera.

## Explicit installation for a clean machine

For reproducible setup use a dedicated environment. These commands work without changing the PowerShell execution policy. Run them before the event with internet available.

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
npm.cmd run dev
```

For macOS or Linux use npm, python3 and .venv/bin/python. Those platforms were not exercised in this audit. The optional ParkVision adapter has separate dependencies. Keep the default local mode and avoid copying production credentials or database URLs into a demo installation.

## Isolated verification

In a second terminal use the same Python environment. Replace python below with .\.venv\Scripts\python.exe when using the dedicated environment. The browser suite expects installed Edge. Set PARKFLOW_BROWSER to chrome for installed Chrome.

```powershell
python -m pytest -q backend/tests
npm.cmd test
npm.cmd run lint
npm.cmd run build
python -m scripts.qa
python -m scripts.benchmark_requests
```

The QA runner migrates a temporary SQLite file, clears provider credentials, serves the compiled frontend on an unused loopback port and discards its database afterward. Its default run excludes the optional online satellite check. For all browser cases with internet, run **python -m scripts.qa --grep ".*"**. Direct npm e2e targets the configured running application and its tests reset shared demo inventory. Prefer the isolated runner.

## Separate presentation instance

After the production build, run **python -m scripts.qa --rehearse** from the project root. Open [the clean stage instance](http://127.0.0.1:5189/) in a fresh browser tab. The script starts at port 5189 with a new temporary SQLite file, independent of the development database on port 5177. Keep the terminal open. Export the replay before Ctrl+C because temporary inventory is discarded on exit. Relaunch the command for a clean start. This is the recommended venue workflow.

## Rehearsal and reset

1. Choose Offline demo and Schematic for a disconnected venue. Keep localhost running. Satellite, street tiles and explicit online search need internet.
2. Open Driver profile, select Reset Demo and confirm. This replaces shared demo bookings, rewards linked to them, facilities, rule edits and simulation runs. Other open demo tabs in the same browser refresh. It clears this browser's demonstration preferences. Use a dedicated browser profile.
3. Confirm car, dry weather, 32 °C and 24 free at Variety Square. Run Judge Demo, inspect the completion counts, export JSON and repeat. The same seed should give identical traces, even when run IDs differ.
4. Rehearse once with the internet disconnected after packages are installed. Retain the supplied screenshots as a clearly labelled fallback.

## Troubleshooting

- **Connection lost** · Check ports 5177 and 8177 and the terminal output. Stop any previous instance you started, run the launcher once and select Reconnect.
- **Unexpected sign-in** · Select Return to demo in local mode. Check APP_ENV and DATABASE_URL in the environment and .env. Keep hosted instances in production mode.
- **No recommendations** · Check rain, vehicle class, accessibility and active closures. Reset the demo or restore the baseline before assuming the service failed.
- **Upgrade from a previous build** · Stop the process, back up any database you need, install dependencies, migrate and restart. If an older installed web shell persists, reload the site with cache bypassed. Avoid deleting a database to resolve an installation problem.
