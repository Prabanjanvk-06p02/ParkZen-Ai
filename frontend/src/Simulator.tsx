import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Play,
  Maximize,
  Minimize,
  Pause,
  RotateCcw,
  Download,
  Settings2,
  CloudRain,
  Plus,
  Minus,
  CarFront,
  Route,
  TrafficCone,
  ParkingCircle,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { camera, TrafficMap } from "./TrafficMap";
import "./simulation.css";
import { api, fail } from "./core";
import {
  baseline,
  compute,
  inventory,
  type Config,
  type Run,
  type Side,
} from "./metrics";
import { Modal } from "./Panels";
const scenarios = [
  "Normal weekday",
  "Saturday evening",
  "Festival shopping rush",
  "Heavy rainfall",
  "Extreme summer",
  "Sudden facility closure",
  "High two-wheeler demand",
  "100 simultaneous arrivals",
];
const presets = [
  { n: 50, traffic: 0.6 },
  { n: 100, traffic: 1.3 },
  { n: 250, traffic: 2 },
  { rain: true },
  { temp: 42 },
  { closure: true },
  { bikes: true, n: 250 },
  { simultaneous: true },
];

const sides: Side[] = ["traditional", "parkflow"];
const fmt = (n: number | null | undefined) =>
  n == null ? "—" : Number(n.toFixed(2)).toLocaleString("en-IN");
function Panel({
  m,
  stock,
  run,
  side,
  t,
  minute,
  playing,
  zoom,
}: {
  m: ReturnType<typeof compute>;
  stock: ReturnType<typeof inventory>;
  run: Run;
  side: Side;
  t: number;
  minute: { current: number };
  playing: boolean;
  zoom: number;
}) {
  const smart = side === "parkflow";
  const { occupied, inbound } = stock;
  const parked = occupied.reduce((a, v, i) => a + v - run.initial[i], 0);
  const queued = m["Queued vehicles"];
  return (
    <section className={"race-panel " + side}>
      <div className="race-label">
        <span>{smart ? <Route /> : <CarFront />}</span>
        <h2>{smart ? "ParkZen Interceptor" : "Traditional navigation"}</h2>
        <small className={queued ? "jam" : ""}>
          {m.Incomplete === 0
            ? m.Unserved
              ? m.Unserved + " unserved"
              : m.Completed + " arrived"
            : queued
              ? queued + " delayed"
              : smart
                ? inbound.reduce((a, b) => a + b, 0) + " heading to hubs"
                : "No queue"}
        </small>
      </div>
      <div className="map-stage">
        <TrafficMap
          run={run}
          side={side}
          minute={minute}
          zoom={zoom}
          playing={playing}
          sample={t}
        />
        {m.Incomplete === 0 && (
          <div className="race-end">
            {parked
              ? parked +
                " parked across " +
                occupied.filter((n, j) => n > run.initial[j]).length +
                " hubs"
              : "No trips parked"}{" "}
            · {m.Unserved} unserved
          </div>
        )}
      </div>
      <div className="race-stats">
        {[
          ["Zone entries", m["Zone entries"]],
          ["Parked", parked],
          ["Arrived", m.Completed],
          [
            "Avg. trip",
            m["Journey (min)"] == null
              ? "—"
              : m["Journey (min)"].toFixed(1) + " min",
          ],
        ].map(([label, val]) => (
          <div key={label}>
            <strong>{val}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
export default function Simulator() {
  const [params, setParams] = useSearchParams(),
    [cfg, set] = useState<Config>(baseline),
    [scenario, preset] = useState(7),
    [run, load] = useState<Run>(),
    [t, seek] = useState(0),
    [playing, play] = useState(false),
    [advanced, show] = useState(false),
    [busy, wait] = useState(false),
    [preview, mark] = useState(true),
    [zoom, magnify] = useState(0),
    [error, warn] = useState("");
  const [present, focus] = useState(false);
  const [hoveredHub, setHoveredHub] = useState<number | null>(null);
  useEffect(() => {
    if (!present) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") focus(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [present]);
  const minute = useRef(0),
    revision = useRef(0);
  function jump(v: number) {
    minute.current = v;
    seek(v);
  }
  function fetchRun(config: Config, initial = false) {
    const id = ++revision.current;
    wait(true);
    play(false);
    warn("");
    api<Run>(
      initial ? "simulation/preview" : "simulation/start",
      initial ? undefined : config,
    )
      .then((result) => {
        if (id !== revision.current) return;
        load(result);
        set(result.config);
        mark(initial);
        jump(initial ? Math.min(6.6, result.duration) : 0);
        play(!initial);
      })
      .catch((e) => {
        if (id === revision.current) warn(e.message);
      })
      .finally(() => {
        if (id === revision.current) wait(false);
      });
  }
  function start(judge = false) {
    if (judge) {
      preset(7);
      magnify(0);
    }
    fetchRun(judge ? baseline : cfg);
  }
  useEffect(() => {
    const judge = params.has("judge");
    if (judge) setParams({}, { replace: true });
    fetchRun(baseline, !judge);
    return () => {
      revision.current++;
    };
  }, []);
  useEffect(() => {
    if (!playing || !run) return;
    const begin = performance.now(),
      from = minute.current;
    let last = 0,
      id = 0;
    function tick(now: number) {
      const next = Math.min(
        run!.duration,
        from + (Math.max(0, now - begin) * cfg.speed) / 1000,
      );
      minute.current = next;
      if (now - last >= 125 || next === run!.duration) {
        seek(next);
        last = now;
      }
      if (next === run!.duration) play(false);
      else id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, run, cfg.speed]);
  const position = playing ? null : t;
  useEffect(() => {
    if (!run?.run_id) return;
    const clock = setTimeout(() => {
      api("simulation/playback", {
        run_id: run.run_id,
        minute: minute.current,
        speed: cfg.speed,
        playing,
      }).catch(fail);
    }, 100);
    return () => clearTimeout(clock);
  }, [position, playing, cfg.speed, run]);
  const a = run && compute(run, "traditional", t),
    b = run && compute(run, "parkflow", t);
  const rows =
    a && b
      ? (Object.keys(a) as (keyof typeof a)[]).map((name) => ({
          name,
          traditional: a[name],
          parkflow: b[name],
        }))
      : [];
  const distribution = run && sides.map((side) => inventory(run, side, t));
  const change = (v: Partial<Config>) => set({ ...cfg, ...v });
  const apply = (v: Partial<Config>) => {
    if (v.n && v.simultaneous === undefined) preset(-1);
    const next = { ...cfg, ...v };
    set(next);
    fetchRun(next);
  };
  const done = run && t >= run.duration;
  const scale = zoom || (run ? camera(run, t) : 1);
  function toggle() {
    if (preview || !run) {
      start();
      return;
    }
    if (done) {
      jump(0);
      play(true);
      return;
    }
    if (playing) seek(minute.current);
    play(!playing);
  }
  function exportRun() {
    if (!run) return;
    const data = {
      ...run,
      playbackMinute: t,
      playbackSpeed: cfg.speed,
      displayed: rows,
      final: {
        traditional: compute(run, "traditional", run.duration),
        parkflow: compute(run, "parkflow", run.duration),
      },
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "parkflow-" + run.config.seed + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className={present ? "junction presenting" : "junction"}>
      <div className="race-title">
        <div>
          <small>
            JUNCTION 2027 <span> / </span> SITABULDI · NAGPUR
          </small>
          <h1>Impact simulator</h1>
        </div>
        <div>
          <button className="soft" disabled={!run} onClick={exportRun}>
            <Download />
            Export JSON
          </button>
          <button
            className="judge"
            disabled={busy && !preview}
            onClick={() => start(true)}
          >
            <Play />
            Run Judge Demo
          </button>
        </div>
      </div>
      <div className="race-options">
        <select
          aria-label="Scenario"
          value={scenario}
          disabled={busy}
          onChange={(e) => {
            const i = +e.target.value;
            preset(i);
            apply({ ...baseline, simultaneous: false, ...presets[i] });
          }}
        >
          {scenario === -1 && (
            <option value={-1} disabled>
              Custom scenario
            </option>
          )}
          {scenarios.map((s, i) => (
            <option key={i} value={i}>
              {s}
            </option>
          ))}
        </select>
        <select
          aria-label="Vehicles"
          value={cfg.n}
          disabled={busy}
          onChange={(e) => apply({ n: +e.target.value })}
        >
          {[10, 50, 100, 250, 500].map((n) => (
            <option key={n} value={n}>
              {n} vehicles
            </option>
          ))}
        </select>
        <button
          aria-pressed={cfg.closure}
          disabled={busy}
          title="Close the selected facility at minute 4"
          onClick={() => apply({ closure: !cfg.closure })}
        >
          <TrafficCone />
          {cfg.closure ? "Reopen" : "Close"} P{(cfg.facility ?? 0) + 1}
        </button>
        <button
          aria-pressed={cfg.rain}
          disabled={busy}
          onClick={() => apply({ rain: !cfg.rain })}
        >
          <CloudRain />
          Heavy rain
        </button>
        <label>
          Traffic
          <select
            aria-label="Traffic"
            disabled={busy}
            value={cfg.traffic}
            onChange={(e) => apply({ traffic: +e.target.value })}
          >
            {Array.from(new Set([0.6, 1, 1.3, 1.5, 2, 3, cfg.traffic]))
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
          </select>
        </label>
        <label>
          Capacity
          <select
            aria-label="Capacity"
            disabled={busy}
            value={cfg.capacity}
            onChange={(e) => apply({ capacity: +e.target.value })}
          >
            {Array.from(new Set([0.5, 0.75, 1, 1.25, 1.5, 2, cfg.capacity]))
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  {Math.round(n * 100)}%
                </option>
              ))}
          </select>
        </label>
        <button onClick={() => show(true)} disabled={busy}>
          <Settings2 />
          Assumptions
        </button>
      </div>
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button className="soft" onClick={() => start()}>
            Retry
          </button>
        </div>
      )}
      {!run && !error && (
        <div className="race-loading" role="status">
          Calculating both journeys…
        </div>
      )}
      {run && a && b && distribution && (
        <>
          <div className="race-clock">
            <button
              aria-label={present ? "Exit presentation" : "Presentation view"}
              title={present ? "Exit presentation (Esc)" : "Presentation view"}
              onClick={() => focus(!present)}
            >
              {present ? <Minimize /> : <Maximize />}
            </button>
            <button
              className="race-play"
              disabled={busy}
              onClick={toggle}
              aria-label={
                playing
                  ? "Pause"
                  : preview
                    ? "Start"
                    : done
                      ? "Replay"
                      : "Resume"
              }
            >
              {playing ? <Pause /> : <Play />}
              <span>
                {playing
                  ? "Pause"
                  : preview
                    ? "Start"
                    : done
                      ? "Replay"
                      : "Resume"}
              </span>
            </button>
            <button
              title="Reset"
              disabled={busy}
              onClick={() => {
                play(false);
                jump(0);
                mark(false);
                magnify(0);
              }}
            >
              <RotateCcw />
            </button>
            <select
              aria-label="Playback speed"
              value={cfg.speed}
              onChange={(e) => change({ speed: +e.target.value })}
            >
              {[1, 2, 5, 10].map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
            </select>
            <input
              aria-label="Simulation time"
              type="range"
              min={0}
              step=".05"
              max={run.duration}
              value={t}
              style={
                {
                  "--pct": `${Math.min(100, Math.max(0, (100 * t) / (run.duration || 1)))}%`,
                } as CSSProperties
              }
              onChange={(e) => {
                play(false);
                mark(false);
                jump(+e.target.value);
              }}
            />
            <b>
              {t.toFixed(1)} / {run.duration} min
            </b>
            <small>
              {busy
                ? "Calculating…"
                : preview
                  ? "Preview"
                  : done
                    ? "Complete"
                    : playing
                      ? "Running"
                      : "Paused"}{" "}
              · {run.config.n} drivers · Seed {run.config.seed}
            </small>
          </div>
          <div className="race-pair">
            {sides.map((side, i) => (
              <Panel
                m={i ? b : a}
                stock={distribution[i]}
                key={side}
                {...{ side, t, run, minute, playing, zoom }}
              />
            ))}
          </div>
          <div className="race-key">
            <span>
              <i /> {done ? "3–5 entries/min" : "3–5 vehicles"}
            </span>
            <span>
              <i /> {done ? "6+ entries/min" : "6+ vehicles"}
            </span>
            <span>
              <i /> Walking
            </span>
            <span>◆ Destination</span>
            <span>
              <ParkingCircle /> Hub occupancy
            </span>
            <small>
              {done ? "Peak segment demand" : "Current segment load"} ·{" "}
              {run.walk_limit} m walk limit
            </small>
            <div>
              <button
                aria-label="Zoom both maps out"
                disabled={scale <= 1}
                onClick={() =>
                  magnify(Math.max(1, Math.ceil(scale * 2 - 1) / 2))
                }
              >
                <Minus />
              </button>
              <button aria-label="Reset both maps" onClick={() => magnify(0)}>
                {zoom ? zoom + "×" : "Auto"}
              </button>
              <button
                aria-label="Zoom both maps in"
                disabled={zoom >= 3}
                onClick={() =>
                  magnify(Math.min(3, Math.floor(scale * 2 + 1) / 2))
                }
              >
                <Plus />
              </button>
            </div>
          </div>
          <div className="race-note">
            Synthetic road network · Controls restart both strategies with
            matching demand.
            {run.config.closure &&
              " P" +
                ((run.config.facility ?? 0) + 1) +
                (t >= 4 ? " closed at minute 4." : " closes at minute 4.")}
          </div>
          <div className="race-insights">
            <section className="card">
              <div className="race-heading">
                <h3>Trip outcomes</h3>
                <small>
                  {done ? "Final results" : "At " + t.toFixed(1) + " min"}
                </small>
              </div>
              {sides.map((side, i) => {
                const m = i ? b : a;
                return (
                  <div className={"outcome " + side} key={side}>
                    <div>
                      <b>{i ? "ParkZen" : "Traditional"}</b>
                      <small>
                        {m.Completed} arrived · {m.Incomplete} pending ·{" "}
                        {m.Unserved} unserved
                      </small>
                    </div>
                    <div className="outcome-bar">
                      {[m.Completed, m.Incomplete, m.Unserved].map((v, j) => (
                        <i
                          key={j}
                          style={{ width: (100 * v) / run.config.n + "%" }}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="race-deltas">
                {[
                  ["Zone entries", a["Zone entries"] - b["Zone entries"]],
                  ["Vehicle km", a["Vehicle km"] - b["Vehicle km"]],
                  ["CO₂ (kg)", a["CO₂ (kg)"] - b["CO₂ (kg)"]],
                ].map(([label, d]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{fmt(Math.abs(+d))}</strong>
                    {+d > 0 ? "fewer" : +d < 0 ? "more" : "equal"}
                  </div>
                ))}
              </div>
              <small>
                ParkZen compared with traditional navigation. Distance includes
                unsuccessful trips.
              </small>
            </section>
            <section className="card">
              <div className="race-heading">
                <h3>Parking utilisation</h3>
                <small>Occupied / capacity</small>
              </div>
              <div className="race-chart">
                {run.lots.map((_, j) => (
                  <div
                    key={j}
                    title={run.names?.[j]}
                    tabIndex={0}
                    className={hoveredHub === j ? "isHovered" : ""}
                    onMouseEnter={() => setHoveredHub(j)}
                    onMouseLeave={() => setHoveredHub(null)}
                    onFocus={() => setHoveredHub(j)}
                    onBlur={() => setHoveredHub(null)}
                  >
                    {hoveredHub === j && (
                      <span className="bar-tip" role="tooltip">
                        <strong>
                          P{j + 1}
                          {run.names?.[j] ? " · " + run.names[j] : ""}
                        </strong>
                        <span>
                          Trad {distribution[0].occupied[j]}/{run.capacity[j]} ·
                          PZ {distribution[1].occupied[j]}/{run.capacity[j]}
                          {distribution[1].inbound[j]
                            ? " (+" + distribution[1].inbound[j] + " in)"
                            : ""}
                        </span>
                      </span>
                    )}
                    {distribution.map(({ occupied, inbound }, i) => (
                      <div
                        key={i}
                        className={sides[i]}
                        title={
                          sides[i] +
                          " · " +
                          occupied[j] +
                          " / " +
                          run.capacity[j] +
                          " occupied · " +
                          inbound[j] +
                          " inbound"
                        }
                      >
                        <i
                          style={{
                            height: (100 * occupied[j]) / run.capacity[j] + "%",
                          }}
                        />
                      </div>
                    ))}
                    <b>P{j + 1}</b>
                    <small>
                      {run.config.closure &&
                      j === (run.config.facility ?? 0) &&
                      t >= 4
                        ? "Closed"
                        : distribution[1].inbound[j]
                          ? "+" + distribution[1].inbound[j]
                          : "–"}
                    </small>
                  </div>
                ))}
              </div>
              <div className="race-guide">
                <span>Traditional</span>
                <span>ParkZen</span>
                <small>+ inbound to ParkZen hubs</small>
              </div>
            </section>
          </div>
          <section className="card race-table">
            <h3>Strategy comparison</h3>
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Traditional</th>
                  <th>ParkZen</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ name, traditional: x, parkflow: y }) => {
                  const diff =
                    x &&
                    y !== null &&
                    !name.startsWith("Util") &&
                    !(done && (!a.Completed || !b.Completed))
                      ? ((100 * (y - x)) / x) *
                        (["Completed", "Success (%)"].includes(name) ? 1 : -1)
                      : null;
                  return (
                    <tr key={name}>
                      <td>{name}</td>
                      <td>{fmt(x)}</td>
                      <td>{fmt(y)}</td>
                      <td
                        className={
                          diff && diff > 0 ? "green" : diff ? "red" : ""
                        }
                      >
                        {diff === null
                          ? "—"
                          : (diff > 0 ? "+" : "") + diff.toFixed(1) + "%"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p>
              {done && (!a.Completed || !b.Completed)
                ? "Percentage comparisons are hidden because one or both strategies completed no journeys. "
                : "Positive change indicates improvement. "}
              Journey and cost averages include completed trips only. Traffic
              delay counts the extra time from directed road demand. Traditional
              drivers search from the market and stop after five failed
              attempts. ParkZen holds peripheral spaces while drivers travel.
            </p>
            <small>
              {run.config.fuel} L/km + {run.config.idle} L/h of delay ·{" "}
              {run.config.co2} kg CO₂/L. Both strategies share origins,
              departure times, weather and starting occupancy.
            </small>
          </section>
        </>
      )}
      {advanced && (
        <Modal
          title="Simulation assumptions"
          close={() => {
            if (run) set({ ...run.config, speed: cfg.speed });
            show(false);
          }}
        >
          {Object.entries({
            seed: "Random seed",
            traffic: "Traffic multiplier (0.2–3)",
            capacity: "Capacity multiplier (0.1–3)",
            temp: "Temperature °C",
            fuel: "Litres / km",
            co2: "kg CO₂ / litre",
            idle: "Idling litres / hour",
          }).map(([k, v]) => (
            <label key={k}>
              {v}
              <input
                type="number"
                step="any"
                value={Number(cfg[k as keyof Config])}
                onChange={(e) => change({ [k]: +e.target.value })}
              />
            </label>
          ))}
          <label>
            Facility to close at minute 4
            <select
              aria-label="Facility to close"
              value={cfg.facility ?? 0}
              onChange={(e) => change({ facility: +e.target.value })}
            >
              {run?.names?.map((name, j) => (
                <option value={j} key={j}>
                  P{j + 1} · {name}
                </option>
              ))}
            </select>
          </label>
          {Object.entries({
            rain: "Heavy rain",
            road: "Close a road near Variety Square",
            closure: "Close selected facility at minute 4",
            simultaneous: "Simultaneous demand",
            bikes: "Two-wheelers",
          }).map(([k, v]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!!cfg[k as keyof Config]}
                onChange={(e) => change({ [k]: e.target.checked })}
              />
              {v}
            </label>
          ))}
          <button
            className="primary"
            onClick={() => {
              preset(-1);
              show(false);
              start();
            }}
          >
            Run with assumptions
          </button>
        </Modal>
      )}
    </main>
  );
}
