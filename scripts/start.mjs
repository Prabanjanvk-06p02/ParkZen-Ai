import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const win = process.platform === "win32";
const venv = win ? ".venv/Scripts/python.exe" : ".venv/bin/python";
const python = existsSync(venv) ? venv : win ? "python" : "python3";
function setup(bin, args, shell = false) {
  const result = spawnSync(bin, args, { stdio: "inherit", shell });
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!existsSync("node_modules/vite")) setup("npm", ["ci"], win);
if (
  spawnSync(python, [
    "-c",
    "import sys; assert sys.version_info >= (3,11); import fastapi,sqlalchemy,uvicorn,websockets,httpx,alembic,dotenv; from shapely import get_parts; from pydantic import model_validator",
  ]).status !== 0
) {
  if (!existsSync(venv)) setup(python, ["-m", "venv", ".venv"]);
  setup(venv, ["-m", "pip", "install", "-r", "backend/requirements.txt"]);
}
const py = existsSync(venv) ? venv : python;
setup(py, [
  "-c",
  "import sys; assert sys.version_info >= (3,11), 'ParkFlow requires Python 3.11 or newer'",
]);
setup(py, ["-m", "alembic", "upgrade", "head"]);
const api = spawn(
  py,
  [
    "-m",
    "uvicorn",
    "backend.app.main:app",
    "--host",
    "127.0.0.1",
    "--port",
    "8177",
  ],
  { stdio: "inherit" },
);
const ui = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "frontend"],
  { stdio: "inherit" },
);
function stop() {
  api.kill();
  ui.kill();
}
api.on("exit", stop);
ui.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
