# ParkFlow AI
**Beat the traffic before you reach it.**

Junction 2027 · Nagpur, Maharashtra

ParkFlow compares a drive into the market with parking at a peripheral hub and walking the final stretch. The Impact Simulator sends the same drivers through two strategies, counts unsuccessful trips and exports a replayable JSON record.

[Open the Junction 2027 simulator](http://127.0.0.1:5177/simulator) · [Presentation walkthrough](docs/DEMO_SCRIPT.md)

## Run on Windows
Install Node.js 22 and Python 3.11 with pip. Open PowerShell in this directory.

```powershell
npm.cmd run dev
```

On a clean checkout the launcher installs locked Node dependencies and creates a local Python virtual environment if required packages are missing. Internet access is needed for that first install. The launcher migrates SQLite, seeds fictional fixtures and starts both services. Open [ParkFlow](http://127.0.0.1:5177/) or [interactive API documentation](http://127.0.0.1:8177/docs). Ctrl+C stops both services. With npm enabled in your shell, `npm run dev` is equivalent.

Demo and Offline demo need no registration, password, Docker, mapping account or external API key. They share a single local demo driver, operator and admin. Use the top navigation to switch roles. The mode menu changes providers. Use **Driver profile → Reset Demo** and confirm to replace shared fictional fixtures and booking history. Live records remain separate.

## Nearby parking and satellite imagery
Search for an area or drop a pin to see nearby slots. Filter residential or mapped sites. Select Map layers and Satellite to switch imagery. See [coverage, attribution and limitations](docs/PARKING_DATA.md).

## Try the judge workflow
1. Start on the driver map. The Saturday trip from Shankar Nagar to Sitabuldi Main Road is preselected. Click the destination to search or use the map to drop a pin.
2. Compare the two totals. Select a parking row to preview the route. Its chevron opens forecasts and the score explanation. The weather control and preferences change eligibility.
3. Click **Navigate & hold**, then **Simulate parking closure**. Accept an alternative. Check in, follow the walk and return, then check out. The demo permits accelerated check-in. Live check-in requires the facility operator.
4. Inspect points in the driver profile. Use the Operator console to update counts. A second tab will refresh after a WebSocket notification.
5. Select **Run Judge Demo**. Pause, change speed, scrub to the end and export JSON. Compare unserved demand alongside journey time. Try heavy rain and a capacity reduction to challenge the recommendation.

## Clean rehearsal
After building, run `python -m scripts.qa --rehearse` and open [the stage instance](http://127.0.0.1:5189/). Its temporary inventory is separate from the development server. Export results before stopping it.

## Individual commands
Run from this project root, with the Python environment activated if applicable.

```powershell
npm.cmd ci
python -m pip install -r backend/requirements.txt
python -m alembic upgrade head
python -m scripts.seed_database
npm.cmd run api
# Second terminal
npm.cmd run web
```

Regenerate the static data with `python -m scripts.generate_demo_data`. Restart the service and reset demo inventory to use changed data. The schematic is an original synthetic network in Nagpur coordinates. Never use it as verified driving guidance. Offline demo runs entirely against localhost, including its vector map. The production PWA caches the web shell and visited assets. It still needs the local backend.

## Checks
```powershell
python -m pytest -q backend/tests
python -m scripts.benchmark
python -m scripts.benchmark_requests
npm.cmd test
npm.cmd run lint
npm.cmd run build
# With Microsoft Edge installed and the production build available
python -m scripts.qa
```

The isolated QA runner uses its own migrated database. Running npm.cmd run e2e directly resets the configured demo inventory. Use a dedicated local demo instance. Set PARKFLOW_BROWSER to chrome to run with installed Chrome. Tests use a disposable SQLite file for backend and benchmark work.

## Read more
- [Final installation guide](docs/INSTALLATION.md), [conventional navigation comparison](docs/COMPARISON.md) and [pilot business model](docs/BUSINESS_MODEL.md)
- [Architecture](ARCHITECTURE.md) and [implementation plan](PLAN.md)
- [Interceptor audit, formulas, complexity and limitations](docs/ALGORITHM.md)
- [API and permissions](docs/API.md)
- [Hosting, credentials and roles](docs/DEPLOYMENT.md)
- [Three-minute demo](docs/DEMO_SCRIPT.md), [five-minute presentation](docs/PRESENTATION.md) and [judge questions](docs/JUDGE_QA.md)
- [Measured results](docs/VALIDATION.md) and [limitations](docs/LIMITATIONS.md)
- [Optional ParkVision adapter](parkvision/README.md)

This is a hackathon application with synthetic fixtures. Live mode starts without real facilities. Deployment requires verified operators, surveyed locations and local validation. No payments, fines, municipal authorisations or real merchant offers are represented.
