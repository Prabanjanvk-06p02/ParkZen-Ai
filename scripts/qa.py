"""Run the production UI against a freshly migrated disposable demo database."""

import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import uvicorn
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles


def main():
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    dist = root / "frontend/dist"
    if not (dist / "index.html").exists():
        raise SystemExit("Run npm run build first.")
    with tempfile.TemporaryDirectory() as folder, socket.socket() as sock:
        rehearsal = sys.argv[1:] == ["--rehearse"]
        sock.bind(("127.0.0.1", 5189 if rehearsal else 0))
        url = "http://127.0.0.1:" + str(sock.getsockname()[1])
        os.environ.update(
            APP_ENV="local",
            DATABASE_URL="sqlite:///" + str(Path(folder) / "qa.db"),
            REDIS_URL="",
            MAPBOX_TOKEN="",
            OSRM_FOOT_URL="",
            PARKFLOW_URL=url,
        )
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
        from backend.app.main import app, db

        app.mount("/assets", StaticFiles(directory=dist / "assets"))

        @app.get("/{path:path}")
        def shell(path: str):
            return FileResponse(
                dist
                / (
                    path
                    if path in ("icon.svg", "sw.js", "manifest.webmanifest")
                    else "index.html"
                )
            )

        service = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", log_level="warning")
        )
        thread = threading.Thread(target=service.run, kwargs={"sockets": [sock]})
        thread.start()
        try:
            for _ in range(150):
                if service.started:
                    break
                time.sleep(0.1)
            if not service.started:
                raise RuntimeError("Local QA server failed to start")
            if rehearsal:
                print(
                    "ParkFlow rehearsal at",
                    url,
                    "(temporary inventory, Ctrl+C to stop)",
                    flush=True,
                )
                try:
                    while thread.is_alive():
                        thread.join(0.5)
                except KeyboardInterrupt:
                    pass
                return 0
            args = sys.argv[1:]
            if not args:
                args = ["--grep-invert", "satellite imagery"]
            return subprocess.run(
                ["node", "node_modules/@playwright/test/cli.js", "test", *args]
            ).returncode
        finally:
            service.should_exit = True
            thread.join()
            db.engine.dispose()


if __name__ == "__main__":
    sys.exit(main())
