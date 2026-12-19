import { useEffect, useState } from "react";
import { Plus, Minus, Settings2, Building2, Play } from "lucide-react";
import { BarChart, Bar, XAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useNavigate } from "react-router-dom";
import { Polyline, CircleMarker } from "react-leaflet";
import { CityMap } from "./Map";
import {
  usePrefs,
  useData,
  change,
  toast,
  fail,
  money,
  india,
  useTick,
  interpolate,
  type City,
  type Point,
} from "./core";
import { Modal } from "./Panels";
const kinds = [
  "no-parking",
  "designated",
  "two-wheeler only",
  "four-wheeler restriction",
  "one-way",
  "pedestrian",
  "closure",
  "festival",
  "loading",
];
const fmt = (n: number) => n.toLocaleString("en-IN");
function Editor({
  kind,
  item,
  close,
}: {
  kind: string;
  item: any;
  close: () => void;
}) {
  const [v, set] = useState({ ...item });
  const [geometry, geo] = useState(JSON.stringify(item.geometry, null, 1));
  const input = (key: string, label: string, type = "text") => (
    <label key={key}>
      {label}
      <input
        type={type}
        value={v[key] ?? ""}
        step="any"
        onChange={(e) =>
          set({
            ...v,
            [key]: type === "number" ? +e.target.value : e.target.value,
          })
        }
      />
    </label>
  );
  async function save() {
    try {
      const settings = kind === "algorithm-settings";
      const data = settings ? v : { ...v, geometry: JSON.parse(geometry) };
      await change(
        "admin/" + kind + (v.id ? "/" + v.id : ""),
        data,
        settings || v.id ? "PATCH" : "POST",
        "admin",
      );
      toast("City settings updated");
      close();
    } catch (e) {
      fail(e as Error);
    }
  }
  return (
    <Modal
      title={
        kind === "algorithm-settings"
          ? "Ranking & severity"
          : kind === "zones"
            ? "Congestion boundary"
            : "Traffic restriction"
      }
      close={close}
    >
      {kind === "algorithm-settings" ? (
        <>
          {Object.keys(v.weights).map((k) => (
            <label key={k}>
              {k} · {v.weights[k]}
              <input
                type="range"
                value={v.weights[k]}
                onChange={(e) =>
                  set({ ...v, weights: { ...v.weights, [k]: +e.target.value } })
                }
              />
            </label>
          ))}
          <p>Weights are normalised automatically.</p>
          {["Moderate", "High", "Severe"].map((k, i) => (
            <label key={k}>
              {k} starts at
              <input
                type="number"
                value={v.thresholds[i]}
                onChange={(e) =>
                  set({
                    ...v,
                    thresholds: v.thresholds.map((n: number, j: number) =>
                      i === j ? +e.target.value : n,
                    ),
                  })
                }
              />
            </label>
          ))}
        </>
      ) : (
        <>
          {kind === "zones" ? (
            <>
              {input("name", "Name")}
              {input("index", "Index (0–100)", "number")}
              {input("peak", "Peak hours")}
            </>
          ) : (
            <>
              {input("description", "Description")}
              <label>
                Type
                <select
                  value={v.kind}
                  onChange={(e) => set({ ...v, kind: e.target.value })}
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {input("start", "From", "date")}
              {input("end", "Until", "date")}
              {input("hours", "Hours (HH:MM-HH:MM)")}
              {input("url", "Source URL")}
              {["car", "bike", "walk"].map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={v.vehicles.includes(k)}
                    onChange={(e) =>
                      set({
                        ...v,
                        vehicles: e.target.checked
                          ? [...v.vehicles, k]
                          : v.vehicles.filter((x: string) => x !== k),
                      })
                    }
                  />
                  {k}
                </label>
              ))}
            </>
          )}
          <label>
            GeoJSON geometry · longitude first
            <textarea
              rows={8}
              value={geometry}
              onChange={(e) => geo(e.target.value)}
            />
          </label>
        </>
      )}
      <button className="primary" onClick={save}>
        Save changes
      </button>
    </Modal>
  );
}
function form(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget).entries());
}
export default function Console({ admin }: { admin: boolean }) {
  const role = admin ? "admin" : "operator",
    navigate = useNavigate(),
    [vehicle, setV] = useState<"car" | "bike">("car");
  const {
    data: c,
    error,
    refetch,
  } = useData<City>(
    (admin ? "admin/analytics" : "operator/dashboard") + "?vehicle=" + vehicle,
    role,
  );
  const [id, select] = useState(0),
    [area, local] = useState(""),
    [severity, level] = useState(""),
    [date, day] = useState(""),
    [hour, at] = useState(""),
    [code, scan] = useState(""),
    [add, newLot] = useState(false),
    [edit, editor] = useState<any>(),
    [layer, overlay] = useState("Utilisation");
  const mode = usePrefs((s) => s.mode),
    tick = useTick(layer === "Movements", 150);
  const all = c?.hubs || [];
  const filtered = all.filter(
    (h) =>
      (!area || h.area === area) &&
      (!severity ||
        c?.zones.some((z) => z.name === h.area && z.severity === severity)),
  );
  const h = filtered.find((h) => h.id === id) || filtered[0];
  const hubs = admin && !id ? filtered : h ? [h] : [];
  const pred = useData<any[]>(
    "parking/" + h?.id + "/prediction?vehicle=" + vehicle,
    role,
    !!h,
  );
  const [draft, setDraft] = useState<any>({});
  useEffect(() => {
    if (h)
      setDraft({
        price: h.price,
        occupied: h.occupied,
        opens: h.opens,
        closes: h.closes,
        name: h.name,
      });
  }, [h?.id, h?.updated, vehicle]);
  if (error)
    return (
      <div className="center">
        {error.message}
        <button onClick={() => refetch()}>Retry</button>
      </div>
    );
  if (!c) return <div className="skeleton" />;
  const records = c.bookings.filter((b) => {
    const ist = new Date((b.created + 19800) * 1000).toISOString();
    return (
      hubs.some((h) => h.id === b.hub) &&
      (!date || ist.startsWith(date)) &&
      (!hour || ist.slice(11, 13) === hour.slice(0, 2))
    );
  });
  const sum = (k: string) => hubs.reduce((s, h) => s + h[k], 0),
    cap = sum(vehicle),
    used = sum("occupied");
  const revenue = records.reduce((s, b) => s + b.charge, 0);
  const avoided =
    records.filter((b) => b.arrival && b.credit?.avoid).length * 5;
  const stats = admin
    ? {
        Facilities: hubs.length,
        Capacity: cap,
        Available: sum("available"),
        Reserved: sum("reserved"),
        "In transit": sum("held"),
        Utilisation: ((100 * used) / (cap || 1)).toFixed(1) + "%",
        "Modelled cruising reduction": mode === "live" ? "—" : avoided + " min",
        "Modelled CO₂ reduction":
          mode === "live"
            ? "—"
            : ((avoided / 60) * 0.7 * 2.31).toFixed(2) + " kg",
      }
    : {
        Occupied: used,
        Available: sum("available"),
        Incoming: sum("incoming"),
        "Est. revenue": money(revenue),
      };
  const act = async (path: string, data = {}, method = "POST") => {
    try {
      const saved = await change(path, data, method, role);
      if (path === "parking" && typeof saved === "number") select(saved);
      toast("Updated successfully");
      newLot(false);
      scan("");
    } catch (e) {
      fail(e as Error);
    }
  };
  const patch = (data: any) =>
    act("operator/parking/" + h.id, { ...data, vehicle }, "PATCH");
  const blank = c.zones[0]?.geometry || {
    type: "Polygon",
    coordinates: [
      [
        [79.08, 21.14],
        [79.09, 21.14],
        [79.08, 21.15],
        [79.08, 21.14],
      ],
    ],
  };
  return (
    <main className={"dashboard " + (admin ? "municipal" : "operations")}>
      <div className="between wrap">
        <div>
          <h1>{admin ? "City overview" : "Parking operations"}</h1>
          <p>
            {mode === "live"
              ? "Operator inventory"
              : "Nagpur · Simulated operations"}{" "}
            · {admin ? "City admin" : "Operator"}
          </p>
        </div>
        <div className="flex gap-2">
          {admin && (
            <button
              className="soft"
              onClick={() => navigate("/simulator?judge=1")}
            >
              <Play />
              Judge Demo
            </button>
          )}
          <button className="judge" onClick={() => newLot(true)}>
            <Plus />
            Register facility
          </button>
        </div>
      </div>
      <div className="toolbar card">
        <select
          aria-label="Vehicle type"
          value={vehicle}
          onChange={(e) => setV(e.target.value as "car" | "bike")}
        >
          <option value="car">Cars</option>
          <option value="bike">Two-wheelers</option>
        </select>
        {admin && (
          <>
            <select
              aria-label="Locality"
              value={area}
              onChange={(e) => {
                local(e.target.value);
                select(0);
              }}
            >
              <option value="">All localities</option>
              {Array.from(new Set(all.map((h) => h.area))).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Severity"
              value={severity}
              onChange={(e) => {
                level(e.target.value);
                select(0);
              }}
            >
              <option value="">All severities</option>
              {["Low", "Moderate", "High", "Severe"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </>
        )}
        <select
          aria-label="Facility"
          value={id || (!admin ? (h?.id ?? "") : 0)}
          onChange={(e) => select(+e.target.value)}
        >
          {admin && <option value={0}>All facilities</option>}
          {filtered.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Booking date"
          type="date"
          value={date}
          onChange={(e) => day(e.target.value)}
        />
        <input
          aria-label="Booking hour"
          type="time"
          value={hour}
          onChange={(e) => at(e.target.value)}
        />
      </div>
      <div className="stats">
        {Object.entries(stats).map(([k, v]) => (
          <div className="metric" key={k}>
            <small>{k}</small>
            <strong>{typeof v === "number" ? fmt(v) : v}</strong>
          </div>
        ))}
      </div>
      <p>
        Date and hour filter booking activity in IST. Inventory is current.{" "}
        {admin &&
          "Impact estimates assume 5 minutes less cruising per demo check-in reporting zero route exposure, 0.7 L/h and 2.31 kg CO₂/L."}
      </p>
      <div className="twocol">
        {admin && (
          <section className="card">
            <div className="between">
              <h3>Network activity</h3>
              <select
                aria-label="Network layer"
                value={layer}
                onChange={(e) => overlay(e.target.value)}
              >
                {[
                  "Utilisation",
                  "Parking",
                  "Demand",
                  "Congestion",
                  "Movements",
                  "Routes",
                ].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </div>
            <div className="simMap">
              <CityMap
                all
                compact
                hubs={hubs}
                vehicle={vehicle}
                zones={c.zones}
                heat={layer === "Demand"}
                util={layer === "Utilisation"}
                onHub={(h) => select(h.id)}
              >
                {layer === "Congestion" &&
                  c.zones.map((z) => (
                    <CircleMarker
                      key={z.id}
                      center={
                        [...z.geometry.coordinates[0][0]].reverse() as Point
                      }
                      radius={z.index / 3}
                      pathOptions={{ color: "#f54b42", fillOpacity: 0.3 }}
                    />
                  ))}
                {["Routes", "Movements"].includes(layer) &&
                  hubs
                    .filter((h) => h.incoming)
                    .map((h) => {
                      const pts = [c.places[8].point, h.point];
                      return layer === "Routes" ? (
                        <Polyline positions={pts} key={h.id} />
                      ) : (
                        <CircleMarker
                          key={h.id}
                          center={interpolate(pts, (tick % 6000) / 6000)}
                          radius={6}
                        />
                      );
                    })}
              </CityMap>
            </div>
            <p>
              {layer === "Utilisation" &&
                "Occupied capacity is green below 70%, amber from 70%, red from 85%, and grey for closed or unsupported facilities. "}
              Demand circles scale with incoming bookings. Movements and lines
              illustrate active allocations from a common origin. No driver GPS
              history is stored.
            </p>
            <button
              className="soft"
              onClick={() => editor(["algorithm-settings", c.settings])}
            >
              <Settings2 />
              Ranking weights & thresholds
            </button>
          </section>
        )}
        {h ? (
          <section className="card">
            <div className="between">
              <h3>{h.name}</h3>
              <span className={h.closed ? "red" : "green"}>
                {h.closed ? "Closed" : "Open"}
              </span>
            </div>
            <p>
              {h.area} · {h.occupied} of {h[vehicle]} occupied · {h.incoming}{" "}
              incoming
            </p>
            <progress
              className="w-full"
              value={h.occupied}
              max={h[vehicle] || 1}
            />
            <div className="toolbar">
              <button
                className="soft"
                disabled={h.closed || h.available <= 0}
                onClick={() => act("operator/entry", { hub: h.id, vehicle })}
              >
                <Plus />
                Entry
              </button>
              <button
                className="soft"
                disabled={h.occupied <= 0}
                onClick={() => act("operator/exit", { hub: h.id, vehicle })}
              >
                <Minus />
                Exit
              </button>
              <button
                className="soft"
                onClick={() => patch({ closed: !h.closed })}
              >
                {h.closed ? "Reopen" : "Close facility"}
              </button>
              {admin && mode === "live" && (
                <button
                  className="soft"
                  onClick={() => patch({ verified: !h.verified })}
                >
                  {h.verified ? "Revoke verification" : "Verify facility"}
                </button>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                patch(draft);
              }}
            >
              <div className="formgrid">
                {Object.entries({
                  name: "Facility name",
                  price: "₹ per hour",
                  occupied: "Occupied",
                  opens: "Opens",
                  closes: "Closes",
                }).map(([k, l]) => (
                  <label key={k}>
                    {l}
                    <input
                      required
                      type={
                        k === "name"
                          ? "text"
                          : ["opens", "closes"].includes(k)
                            ? "time"
                            : "number"
                      }
                      value={draft[k] ?? ""}
                      onChange={(e) =>
                        setDraft({ ...draft, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
              <button className="primary mt-3">Save facility</button>
            </form>
          </section>
        ) : (
          <section className="card">
            No facilities match this selection.
          </section>
        )}
        <section className="card">
          <h3>{admin ? "Hourly requests · IST" : "Estimated free spaces"}</h3>
          <p>
            {admin
              ? "Booking activity for this selection"
              : (h?.name ?? "No facility") +
                " · " +
                (mode === "live" ? "Estimated" : "Synthetic forecast")}
          </p>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart
              data={
                admin
                  ? Array.from({ length: 24 }, (_, i) => ({
                      name: i,
                      value: records.filter(
                        (x) =>
                          new Date((x.created + 19800) * 1000).getUTCHours() ===
                          i,
                      ).length,
                    }))
                  : pred.data?.map((x) => ({
                      name: x.minutes ? "+" + x.minutes + "m" : "Now",
                      value: x.predicted,
                    })) || []
              }
            >
              <XAxis dataKey="name" />
              <Tooltip />
              <Bar
                dataKey="value"
                fill="#10b981"
                radius={5}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
          {!admin && h && (
            <p aria-label="Free space forecast">
              {pred.error
                ? "Forecast unavailable"
                : (pred.data
                    ?.map(
                      (x) =>
                        (x.minutes ? "+" + x.minutes + " min" : "Now") +
                        " · " +
                        x.predicted +
                        " free",
                    )
                    .join("  /  ") ?? "Loading forecast…")}
            </p>
          )}
          {admin && (
            <>
              <h4>Under 50% utilised</h4>
              <p>
                {hubs
                  .filter((x) => x.occupied < x[vehicle] / 2)
                  .map((x) => x.name)
                  .join(", ") || "None in this selection"}
              </p>
              <p>
                {h?.name} · Free space forecast{" "}
                {pred.data
                  ?.map((x) => x.minutes + "m → " + x.predicted)
                  .join(" · ")}
              </p>
            </>
          )}
        </section>
        <section className="card">
          <h3>Bookings & check-in</h3>
          <div className="toolbar">
            <input
              aria-label="Booking code"
              placeholder="Enter QR booking code"
              value={code}
              onChange={(e) => scan(e.target.value.toUpperCase().trim())}
            />
            {["check-in", "check-out", "cancel"].map((k) => (
              <button
                key={k}
                disabled={!code}
                className="soft"
                onClick={() =>
                  act("reservations/" + encodeURIComponent(code) + "/" + k)
                }
              >
                {k}
              </button>
            ))}
          </div>
          {!records.length && <p>No bookings for this selection.</p>}
          {records.slice(0, 15).map((x) => (
            <button
              key={x.id}
              className="searchRow"
              onClick={() => scan(x.code)}
            >
              {x.code} · {x.status}
              <small>{india(x.created)}</small>
            </button>
          ))}
        </section>
        {admin &&
          (["zones", "rules"] as const).map((k) => (
            <section className="card" key={k}>
              <div className="between">
                <h3>
                  {k === "zones"
                    ? "Congestion zones"
                    : "Simulated restrictions"}
                </h3>
                <button
                  className="soft"
                  onClick={() =>
                    editor([
                      k,
                      k === "zones"
                        ? { name: "", index: 65, geometry: blank }
                        : {
                            description: "",
                            kind: "closure",
                            geometry: blank,
                            vehicles: ["car", "bike"],
                            enabled: true,
                            start: "2020-01-01",
                            end: "2099-12-31",
                            hours: "00:00-23:59",
                          },
                    ])
                  }
                >
                  <Plus />
                  Add
                </button>
              </div>
              {c[k].map((x) => (
                <div className="between line" key={x.id}>
                  <button onClick={() => editor([k, x])}>
                    {x.name || x.description}
                  </button>
                  {k === "rules" ? (
                    <input
                      type="checkbox"
                      aria-label={"Enable " + x.description}
                      checked={x.enabled}
                      onChange={() =>
                        act(
                          "admin/rules/" + x.id,
                          { ...x, enabled: !x.enabled },
                          "PATCH",
                        )
                      }
                    />
                  ) : (
                    <b>
                      {x.severity} · {x.index}
                    </b>
                  )}
                </div>
              ))}
            </section>
          ))}
      </div>
      {edit && <ModalEditor values={edit} close={() => editor(undefined)} />}
      {add && (
        <Modal title="Register parking" close={() => newLot(false)}>
          <form
            onSubmit={(e) => {
              const f = form(e);
              act("parking", { ...f, point: [+f.lat, +f.lng] });
            }}
          >
            <div className="formgrid">
              {[
                "name",
                "area",
                "address",
                "lat",
                "lng",
                "car",
                "bike",
                "price",
              ].map((k, i) => (
                <label key={k}>
                  {k}
                  <input
                    required
                    type={i < 3 ? "text" : "number"}
                    name={k}
                    step="any"
                    defaultValue={["", "", "", 21.1458, 79.0882, 50, 80, 20][i]}
                  />
                </label>
              ))}
            </div>
            <button className="primary mt-4">
              <Building2 />
              Register
            </button>
          </form>
        </Modal>
      )}
    </main>
  );
}
function ModalEditor({ values, close }: { values: any[]; close: () => void }) {
  return <Editor kind={values[0]} item={values[1]} close={close} />;
}
