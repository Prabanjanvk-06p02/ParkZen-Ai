import { previewHubs } from "./preview";
import { useEffect, useState, useRef, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import {
  CarFront,
  Bike,
  Footprints,
  SlidersHorizontal,
  ChevronRight,
  Navigation,
  Clock3,
  MapPin,
  Search as Magnifier,
  TrendingDown,
  LoaderCircle,
  LocateFixed,
  ArrowRight,
  Check,
  TriangleAlert,
  CloudSun,
  CloudRain,
  Route as Road,
  Bookmark,
  Volume2,
  VolumeX,
  X,
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
} from "lucide-react";
import { CityMap } from "./Map";
import {
  usePrefs,
  useData,
  useTick,
  useDebounced,
  api,
  fail,
  change,
  gps,
  interpolate,
  duration,
  tr,
  say,
  toast,
  money,
  india,
  type City,
  type Mapped,
  type Place,
  type Hub,
  type Point,
  type Option,
  type Result,
  type Route,
} from "./core";
import { Modal, Preferences, Weather } from "./Panels";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
type Key = "origin" | "dest";
type Journey = {
  option?: Option;
  drive: Route;
  code?: string;
  origin: Place;
  dest: Place;
  vehicle: "car" | "bike";
};
function Search({
  field,
  places,
  close,
  pick,
  choose,
}: {
  field: Key;
  places: Place[];
  close: () => void;
  pick: () => void;
  choose: (p: Place) => void;
}) {
  const p = usePrefs(),
    [term, set] = useState(""),
    q = useDebounced(term, 130).toLowerCase();
  const [remote, remoteSet] = useState<Place[]>([]);
  const [searching, search] = useState(false);
  const [notice, inform] = useState("");
  const refTerm = useRef(term);
  refTerm.current = term;
  useEffect(() => {
    remoteSet([]);
    inform("");
  }, [term]);
  async function lookup() {
    search(true);
    try {
      const args = new URLSearchParams({
        q: term.trim() + ", Nagpur",
        bbox: "78.93,21.0,79.25,21.29",
        limit: "8",
        lang: "en",
      });
      const r = await fetch("https://photon.komoot.io/api/?" + args, {
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw Error();
      const found = (await r.json()).features
        .map((x: any) => ({
          name: [x.properties.name, x.properties.street, x.properties.district]
            .filter(Boolean)
            .join(", "),
          point: [x.geometry.coordinates[1], x.geometry.coordinates[0]],
        }))
        .filter((x: Place) => x.name);
      if (refTerm.current === term) {
        remoteSet(found);
        inform(
          found.length
            ? "Photon · © OpenStreetMap contributors"
            : "No online matches. Pick a point on the map.",
        );
      }
    } catch {
      if (refTerm.current === term)
        inform("Online search unavailable. Pick a point on the map.");
    } finally {
      search(false);
    }
  }
  const results = [
    ...remote,
    ...places.filter((x) =>
      x.name.toLowerCase().replace(/\s/g, "").includes(q.replace(/\s/g, "")),
    ),
  ];

  const groups: [string, Place[]][] = q
    ? [["Results", results]]
    : [
        ["Saved", p.saved],
        ["Recent", p.recent],
        ["Popular in Nagpur", places],
      ];
  return (
    <Modal
      title={field === "origin" ? "Choose starting point" : "Where to?"}
      close={close}
    >
      <input
        autoFocus
        className="searchInput"
        type="search"
        placeholder="Search Nagpur destinations"
        value={term}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) choose(results[0]);
        }}
      />
      <div className="flex gap-2 mt-3">
        <button className="soft" onClick={() => gps(choose)}>
          <LocateFixed /> Current location
        </button>
        <button className="soft" onClick={pick}>
          <MapPin /> Pick on map
        </button>
      </div>
      {p.mode !== "offline" && term.trim().length >= 3 && (
        <button
          className="soft w-full mt-2"
          disabled={searching}
          onClick={lookup}
        >
          {searching ? "Searching…" : "Search online in Nagpur"}
        </button>
      )}
      {notice && <p>{notice}</p>}
      {groups.map(([name, items]) =>
        items.length ? (
          <section key={name}>
            <h4>{name}</h4>
            {items.map((x, i) => (
              <button key={i} className="searchRow" onClick={() => choose(x)}>
                <MapPin />
                {x.name}
                <ChevronRight />
              </button>
            ))}
          </section>
        ) : null,
      )}
      {!results.length && !notice && !searching && (
        <p>No local match. You can choose a point on the map.</p>
      )}
    </Modal>
  );
}
function Details({
  h,
  o,
  close,
  go,
}: {
  h: Hub;
  o?: Option;
  close: () => void;
  go?: (reserve: boolean) => void;
}) {
  const p = usePrefs();
  const weather = useData("weather", "driver", p.mode === "live");
  const pred = useData<any[]>(
    "parking/" +
      h.id +
      "/prediction?vehicle=" +
      p.vehicle +
      "&temp=" +
      p.temp +
      "&rain=" +
      (p.mode === "live" ? (weather.data?.rain ?? p.rain) : p.rain) +
      "&hour=" +
      p.hour,
  );
  return (
    <Modal title={h.name} close={close}>
      <p>
        {h.address} ·{" "}
        {h.verified
          ? "Verified listing"
          : p.mode === "live"
            ? "Unverified listing"
            : "Demo facility"}
      </p>
      <div className="statgrid">
        <div>
          <strong>
            {h.available} / {h[p.vehicle]}
          </strong>
          Free spaces
        </div>
        <div>
          <strong>{money(h.price)}</strong>Per hour
        </div>
        <div>
          <strong>
            {h.opens} – {h.closes}
          </strong>
          Opening hours
        </div>
        <div>
          <strong>{h.occupied}</strong>Occupied
        </div>
      </div>
      <p>
        {["covered", "cctv", "ev", "accessible"]
          .filter((k) => h[k])
          .map(
            (k) =>
              ({
                ev: "EV charging",
                cctv: "CCTV",
                accessible: "Accessible parking",
                covered: "Covered",
              })[k],
          )
          .join(" · ") || "Open lot"}{" "}
        · {h.car} cars / {h.bike} bikes
      </p>
      <h4>Estimated availability</h4>
      {pred.error && (
        <button className="soft" onClick={() => pred.refetch()}>
          Retry forecast
        </button>
      )}
      {pred.isLoading && <p role="status">Loading forecast…</p>}
      <div className="forecast">
        {pred.data?.map((r) => (
          <div key={r.minutes}>
            <b>{r.predicted}</b>
            {r.minutes ? "+" + r.minutes + " min" : "Now"}
          </div>
        ))}
      </div>
      <p>{pred.data?.[1]?.explanation}</p>
      {o ? (
        <>
          <h4>Why recommended?</h4>
          <p>{o.badges.join(" · ")}</p>
          <p>
            {o.saved == null
              ? "Direct comparison unavailable. "
              : o.saved > 0
                ? "Saves about " + o.saved + " minutes. "
                : o.saved === 0
                  ? "Same rounded time as direct. "
                  : o.saved < 0
                    ? "Adds " + -o.saved + " minutes. "
                    : ""}
            {o.drive.exposure
              ? o.drive.exposure + " m in congestion. "
              : "Avoids the destination zone while driving. "}
            {o.forecast.predicted} expected spaces on arrival at a confidence
            score of {o.forecast.confidence}/100. Arrive at your destination by{" "}
            {o.eta} IST.
          </p>
          <h4>Score breakdown · {o.score}/100</h4>
          {Object.entries(o.parts).map(([k, v]) => (
            <div className="score" key={k}>
              <span>{k}</span>
              <progress value={v} max="100" />
              {Math.round(v)}
            </div>
          ))}
          <p>
            Weighted average less {o.penalty} points.{" "}
            {Object.entries(o.penalties || {})
              .filter(([, v]) => v > 0)
              .map(([k, v]) => k + " −" + v)
              .join(" · ")}
            <br />
            Weights ·{" "}
            {Object.entries(o.weights || {})
              .map(([k, v]) => k + " " + v)
              .join(" / ")}
            <br />
            {o.forecast.explanation}
          </p>
          <p>
            {o.drive.meters} m driving · {o.drive.source} driving ·{" "}
            {o.walk.source} walking. Accessibility of walking routes is
            unverified.
          </p>
          {go && (
            <>
              <button className="primary" onClick={() => go(false)}>
                <Navigation />
                {tr("Navigate & hold")}
              </button>
              <button className="soft w-full mt-2" onClick={() => go(true)}>
                Reserve in app & navigate
              </button>
              <small>
                Virtual allocation only. Physical spaces are not guaranteed.
              </small>
            </>
          )}
        </>
      ) : (
        <p>
          No eligible route for these trip settings. Check the hours, walking
          limit, vehicle and restrictions.
        </p>
      )}
    </Modal>
  );
}
function NavigationPanel({
  trip,
  result,
  city,
  finish,
  replan,
  setPos,
  drivingOrigin,
}: {
  trip: Journey;
  result: Result;
  city: City;
  finish: () => void;
  replan: (o: Option) => void;
  setPos: (p: Point, walk: boolean, back: boolean) => void;
  drivingOrigin: (p: Point) => void;
}) {
  const p = usePrefs(),
    now = useTick(true, 500),
    o = trip.option,
    b = useData("reservations/" + trip.code, "driver", !!trip.code);
  const booking = b.data,
    parked = booking?.status === "parked";
  const [back, reverse] = useState(false),
    [paused, pause] = useState(false),
    [steps, advance] = useState(0),
    [hide, ignore] = useState(0),
    [others, show] = useState(false);
  const live = p.mode === "live";
  useEffect(() => {
    if (
      booking?.status === "ended" ||
      (b.isError && b.error?.message === "Unknown booking code")
    ) {
      finish();
      toast(
        booking?.status === "ended"
          ? "Parking session completed"
          : "This booking has been reset",
      );
    }
  }, [booking?.status, b.isError]);
  const route = parked && o ? o.walk : trip.drive;
  const progress = Math.min(1, steps / (parked ? 34 : 60));
  const coords = interpolate(route.points, back ? 1 - progress : progress);
  const [actual, locate] = useState<Point>();
  useEffect(() => {
    if (live && navigator.geolocation) {
      const id = navigator.geolocation.watchPosition(
        ({ coords }) => locate([coords.latitude, coords.longitude]),
        () => toast("GPS unavailable. Showing planned route."),
      );
      return () => navigator.geolocation.clearWatch(id);
    }
  }, [live]);
  const current = actual || coords;
  useEffect(() => {
    setPos(current, parked, back);
    if (!parked && steps % 10 === 0 && !live && steps) drivingOrigin(current);
  }, [steps, parked, back, actual]);
  useEffect(() => {
    if (actual && !parked) drivingOrigin(actual);
  }, [actual]);
  useEffect(() => {
    if (!live && !paused && (parked || !result.path_blocked) && progress < 1)
      advance((n) => n + 1);
  }, [now]);
  const h = city.hubs.find((x) => x.id === o?.hub.id);
  const seconds = booking
    ? Math.max(0, Math.ceil(booking.expires - now / 1000))
    : 900;
  const invalid =
    o &&
    !parked &&
    (h?.closed ||
      !seconds ||
      ["expired", "cancelled"].includes(booking?.status));
  const best = result.options.find((x) => x.hub.id !== h?.id);
  const currentPlan = result.held_route;
  const closure = !parked && result.path_blocked;
  const improved =
    best && currentPlan && best.seconds + 240 <= currentPlan.seconds;
  const trafficShift =
    currentPlan &&
    currentPlan.drive.minutes >= Math.ceil(route.minutes * (1 - progress)) + 4;
  const changedConditions =
    !!booking && !!h && (!currentPlan || (o && o.walk.meters > result.limit));
  const caution =
    !parked &&
    (invalid ||
      closure ||
      ((improved || trafficShift || changedConditions) && now > hide));
  const title = parked
    ? tr(back ? "Return to vehicle" : "Walk to destination")
    : tr("Drive to") + " " + (h?.name || trip.dest.name);
  useEffect(() => {
    say(title);
  }, [title]);
  useEffect(() => {
    if (caution && p.notifications)
      say(
        "Route update. " +
          (best?.hub.name || "Choose another parking facility"),
      );
  }, [!!caution]);
  async function act(kind: string) {
    try {
      if (!trip.code) {
        finish();
        return;
      }
      const res = await change("reservations/" + trip.code + "/" + kind);
      if (res.status === "parked") {
        advance(0);
        pause(false);
        toast("Checked in · Green points credited");
        if (!live && !route.exposure)
          await change("rewards/" + trip.code + "/avoid");
      } else finish();
    } catch (e) {
      fail(e as Error);
    }
  }
  useEffect(() => {
    if (!live && parked && progress === 1 && !back)
      change("rewards/" + trip.code + "/walk").catch(fail);
  }, [parked, progress === 1, back]);
  const remaining = actual
    ? Math.min(
        ...route.points
          .map((x, i) => [
            Math.hypot(
              (x[0] - actual[0]) * 111200,
              (x[1] - actual[1]) * 103850,
            ),
            i,
          ])
          .sort((a, b) => a[0] - b[0])
          .slice(0, 1)
          .map(
            ([d, i]) =>
              d +
              (route.meters * (back ? i : route.points.length - 1 - i)) /
                Math.max(1, route.points.length - 1),
          ),
      )
    : route.meters * (1 - progress);
  return (
    <div className="panel navPanel">
      <div className="between">
        <span className="eyebrow">
          {live ? "GPS navigation" : "Simulated navigation"}
        </span>
        <button
          className="icon"
          title="Voice guidance"
          onClick={() => {
            p.set({ voice: !p.voice });
            say(title);
          }}
        >
          {p.voice ? <Volume2 /> : <VolumeX />}
        </button>
      </div>
      <h2>{title}</h2>
      <div className="between">
        <strong>
          {Math.ceil((route.minutes * remaining) / Math.max(1, route.meters))}{" "}
          min · {Math.round(remaining)} m
        </strong>
        {!live && (
          <button className="soft" onClick={() => pause(!paused)}>
            {paused ? <Play /> : <Pause />}
            {paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>
      <progress
        className="w-full"
        value={1 - Math.min(1, remaining / Math.max(1, route.meters))}
        max="1"
      />
      {route.steps.length ? (
        <details>
          <summary>Directions</summary>
          {route.steps.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      ) : (
        <p>
          {route.source} · Follow the {parked ? "green dashed" : "blue"} route.{" "}
          {live && route.estimated
            ? "Estimate only. No verified directions."
            : ""}
        </p>
      )}
      {(caution || others) && (
        <div className="warning">
          <h4>
            {h?.closed
              ? tr("Parking closed")
              : invalid
                ? "Hold no longer active"
                : closure
                  ? "Road closed on your route"
                  : improved
                    ? "A faster route is available"
                    : changedConditions
                      ? "Check current conditions"
                      : "Route update"}
          </h4>
          {closure && currentPlan && !invalid && (
            <button
              className="soft w-full mb-2"
              onClick={() => replan(currentPlan)}
            >
              Reroute to the same parking · keep hold
            </button>
          )}
          {(others
            ? result.options.filter((x) => x.hub.id !== h?.id)
            : best
              ? [best]
              : []
          )
            .slice(0, 3)
            .map((x) => (
              <button
                className="soft w-full mb-2"
                key={x.hub.id}
                onClick={() => replan(x)}
              >
                Switch to {x.hub.name} · {x.walk.minutes} min walk
              </button>
            ))}
          {!best && (
            <p>No alternative fits. End the route to adjust preferences.</p>
          )}
          {!invalid && !closure && (
            <button
              onClick={() => {
                ignore(Date.now() + 60000);
                show(false);
              }}
            >
              Keep current route
            </button>
          )}
        </div>
      )}
      {booking && (
        <>
          <div className="qr">
            <QRCodeSVG value={booking.code} size={84} />
            <div>
              <small>Booking ID</small>
              <strong>{booking.code}</strong>
              {parked ? (
                <p>
                  {duration(Math.floor(now / 1000 - booking.arrival))} parked ·{" "}
                  {money(
                    booking.price *
                      Math.ceil((now / 1000 - booking.arrival) / 3600),
                  )}
                </p>
              ) : (
                <p>
                  {booking.status} · {duration(seconds)} left
                </p>
              )}
            </div>
          </div>
          {parked ? (
            <>
              <p>Checked in {india(booking.arrival)}</p>
              <button
                className="primary"
                onClick={() => {
                  reverse(!back);
                  advance(0);
                }}
              >
                <Footprints />
                {tr(back ? "Walk to destination" : "Return to vehicle")}
              </button>
              {!live && (
                <>
                  <button
                    className="soft w-full mt-2"
                    onClick={() => {
                      const n = prompt("How many free spaces do you see?");
                      if (n !== null)
                        change(
                          "rewards/" + trip.code + "/report?count=" + Number(n),
                        )
                          .then(() => toast("Report verified"))
                          .catch(fail);
                    }}
                  >
                    Report free spaces
                  </button>
                  <button
                    className="soft w-full mt-2"
                    onClick={() => act("check-out")}
                  >
                    {tr("Check out")}
                  </button>
                </>
              )}
              {live && <p>Show this code to your operator at exit.</p>}
            </>
          ) : (
            <>
              <p>
                Virtual {booking.status === "reserved" ? "reservation" : "hold"}{" "}
                · No physical guarantee
              </p>
              {!live && !invalid && !closure && (
                <button className="primary" onClick={() => act("check-in")}>
                  <Check />
                  {tr("Check in")} · demo
                </button>
              )}
              {live && <p>Show this code at the entrance for check-in.</p>}
              {!live && !h?.closed && (
                <button
                  className="soft mt-2 w-full"
                  onClick={() =>
                    change(
                      "operator/parking/" + h?.id,
                      { closed: true },
                      "PATCH",
                      "operator",
                    ).catch(fail)
                  }
                >
                  Simulate parking closure
                </button>
              )}
              <button
                className="soft w-full mt-2"
                onClick={() => show(!others)}
              >
                Other parking options
              </button>
            </>
          )}
        </>
      )}
      {!parked && (
        <button
          className="plain w-full mt-2"
          onClick={() =>
            (invalid && !seconds) ||
            booking?.status === "cancelled" ||
            booking?.status === "ended"
              ? finish()
              : act("cancel")
          }
        >
          End navigation
        </button>
      )}
    </div>
  );
}
export default function Driver() {
  const p = usePrefs(),
    navigate = useNavigate();
  const [modal, open] = useState(""),
    [pick, setPick] = useState<Key>(),
    [selected, select] = useState(0),
    [detail, inspect] = useState<number>(),
    [busy, setBusy] = useState(false),
    [snap, setSnap] = useState(1);
  const drag = useRef<number | null>(null);
  const collapse = (closed: boolean) => setSnap(closed ? 0 : 1);
  const collapsed = snap === 0;
  const [trip, start] = useState<Journey | undefined>(() => {
    if (!sessionStorage.trip) return;
    try {
      const saved = JSON.parse(sessionStorage.trip);
      if (
        saved?.drive?.points?.length &&
        saved.dest?.point &&
        saved.origin?.point
      )
        return saved;
    } catch {
      /* Ignore an interrupted browser write. */
    }
    delete sessionStorage.trip;
  });
  const [pos, move] = useState<{
      point: Point;
      walk: boolean;
      back: boolean;
    }>(),
    [tracking, track] = useState<Point>();
  const [showExamples, setExamples] = useState(true);
  const examples = useMemo(
    () =>
      p.mode === "live" && !trip ? previewHubs(p.dest.point, p.vehicle) : [],
    [p.mode, p.dest.point, p.vehicle, trip],
  );
  const [near, nearby] = useState(false),
    [radius, range] = useState(1000),
    [kind, filter] = useState("All"),
    [mapped, showMap] = useState<Mapped>();
  const [direct, setDirect] = useState(false);
  const city = useData<City>("city?vehicle=" + (trip?.vehicle ?? p.vehicle));
  useEffect(() => {
    if (p.mode === "live" || trip) return;
    change("demo/neighbourhood", {
      origin: p.dest.point,
      destination: p.dest.point,
    }).catch(fail);
  }, [p.dest.point.join(","), p.mode]);
  const weather = useData("weather", "driver", p.mode === "live");
  const q = {
    ...p,
    vehicle: trip?.vehicle ?? p.vehicle,
    origin: tracking || trip?.origin.point || p.origin.point,
    destination: trip?.dest.point || p.dest.point,
    booking_code: trip?.code,
    current_path: trip?.drive.points
      .slice(
        tracking
          ? trip.drive.points.reduce((idx, pt, i, all) => {
              const delta = (x: Point) =>
                Math.hypot(x[0] - tracking[0], x[1] - tracking[1]);
              return delta(pt) < delta(all[idx]) ? i : idx;
            }, 0)
          : 0,
      )
      .slice(0, 5000),
    ...(p.mode === "live" ? weather.data : {}),
  };
  const query = useDebounced(JSON.stringify(q), 150);
  const result = useQuery<Result>({
    queryKey: ["compare", query],
    queryFn: ({ signal }) =>
      api("routes/compare", JSON.parse(query), "POST", "driver", signal),
    placeholderData: (r) => r,
    refetchInterval: trip && p.mode === "live" ? 60000 : false,
  });
  useEffect(() => {
    if (trip?.code && result.error?.message === "Unknown booking code") {
      start(undefined);
      track(undefined);
      move(undefined);
      toast("Booking no longer exists. Refreshed parking options.");
    }
  }, [result.error, trip?.code]);
  const data = result.data,
    c = city.data;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (trip) sessionStorage.trip = JSON.stringify(trip);
    else delete sessionStorage.trip;
  }, [trip]);
  useEffect(() => {
    select(0);
    setVisible(false);
    setDirect(false);
  }, [p.origin, p.dest, p.profile, p.vehicle]);
  useEffect(() => {
    if (data && !selected && !trip)
      setDirect(
        Boolean(data.direct && (!data.zone || data.faster === "direct")),
      );
  }, [data?.zone?.id, data?.faster, query, !!data]);
  if ((city.error && !c) || (result.error && !data))
    return (
      <div className="center failed" role="alert">
        <Road />
        <h2>Couldn’t load the route</h2>
        <p>{(city.error || result.error)?.message}</p>
        <button
          className="soft"
          onClick={() => {
            city.refetch();
            result.refetch();
          }}
        >
          Retry
        </button>
      </div>
    );
  if (!data || !c)
    return (
      <div className="skeleton" role="status" aria-label="Finding routes" />
    );
  const options = data.options,
    chosen = options.find((o) => o.hub.id === selected) || options[0],
    d = data.direct;
  const active = trip?.option || chosen,
    z = data.zone;
  const normal = (direct && !!d) || !chosen;
  const choose = (k: Key, x: Place) => {
    p.set({
      [k]: x,
      recent: [x, ...p.recent.filter((y) => y.name !== x.name)].slice(0, 4),
    });
    if (k === "dest") {
      nearby(true);
      filter("All");
      range(1000);
    }
    setPick(undefined);
    open("");
    collapse(false);
  };
  const close = () => {
    open("");
    inspect(undefined);
  };
  async function go(o?: Option, reserve = false) {
    if (busy) return;
    setBusy(true);
    try {
      const same = !!trip?.code && trip.option?.hub.id === o?.hub.id;
      const b = same
        ? { code: trip.code }
        : o
          ? await change(reserve ? "reservations" : "holds", {
              hub: o.hub.id,
              vehicle: trip?.vehicle ?? p.vehicle,
              eta: o.drive.seconds / 60,
              hour: p.hour,
              replace_code: trip?.code,
            })
          : undefined;
      const drive = o?.drive || d;
      start({
        option: o,
        drive,
        code: b?.code,
        origin: { ...p.origin, point: drive.points[0] },
        dest: trip?.dest ?? p.dest,
        vehicle: trip?.vehicle ?? p.vehicle,
      });
      close();
      move(undefined);
      collapse(false);
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy(false);
    }
  }
  const h = c.hubs.find((x) => x.id === detail),
    detailOption = options.find((o) => o.hub.id === detail);
  const save = p.saved.some((x) => x.name === p.dest.name);
  const distance = (pt: Point) =>
    Math.round(
      Math.hypot(
        (pt[0] - p.dest.point[0]) * 111200,
        (pt[1] - p.dest.point[1]) * 103850,
      ),
    );
  const browsing = near && !trip;
  const match = (pt: Point) => !browsing || distance(pt) <= radius;
  const noReports =
    p.mode === "live" &&
    !c.hubs.some((x) => x.verified && distance(x.point) <= radius);
  const canPreview =
    browsing &&
    noReports &&
    kind !== "Mapped" &&
    examples.some((x) => match(x.point));
  const preview = canPreview && showExamples;
  const inventory = (preview ? examples : c.hubs).filter(
    (x) =>
      (preview || p.mode !== "live" || x.verified) &&
      match(x.point) &&
      (!browsing ||
        kind === "All" ||
        (kind === "Homes" && x.residential) ||
        (kind === "Free slots" && x.available > 0)),
  );
  const records = (c.mapped || []).filter(
    (x) =>
      match(x.point) &&
      (!browsing ||
        kind === "All" ||
        kind === "Mapped" ||
        (kind === "Homes" && x.kind === "Residential")),
  );
  const found: (Hub | Mapped)[] = [...inventory, ...records].sort(
    (a, b) => distance(a.point) - distance(b.point),
  );
  const sample = preview ? inventory.find((x) => x.id === detail) : undefined;
  const list = visible ? options : options.slice(0, 3);
  const onlyRoute = trip ? !trip.option : normal;
  const drive = trip?.drive || (normal ? d : chosen.drive);
  const walk =
    pos?.back && active
      ? { ...active.walk, points: [...active.walk.points].reverse() }
      : active?.walk;
  return (
    <main className={"driver " + (pick ? "picking" : "")}>
      <CityMap
        sheet={pick ? 0 : snap}
        origin={trip?.origin.point || p.origin.point}
        dest={trip?.dest.point || p.dest.point}
        drive={!pos?.walk ? drive : undefined}
        walk={!onlyRoute ? walk : undefined}
        position={pos?.point}
        selected={onlyRoute ? undefined : active?.hub.id}
        hubs={inventory}
        nearby={browsing}
        radius={radius}
        mapped={records}
        onMapped={(id) => showMap(records.find((x) => x.id === id))}
        zones={c.zones}
        onHub={(x) => {
          if (!pick || x.preview) inspect(x.id);
          else choose(pick, { name: x.name, point: x.point });
        }}
        onPoint={
          trip
            ? undefined
            : (pt) =>
                choose(pick || "dest", {
                  name:
                    "Dropped pin " + pt[0].toFixed(4) + ", " + pt[1].toFixed(4),
                  point: pt,
                })
        }
        onGps={!trip ? (x) => choose("origin", x) : undefined}
      />
      {!pick && !trip && (
        <div className="tripSearch">
          <Magnifier className="magnifier" />
          <div className="searchText">
            <button
              className="destinationField"
              onClick={() => open("dest")}
              title="Search destinations"
            >
              <span>{p.dest.name}</span>
              <ChevronDown />
            </button>
            <button
              className="originField"
              onClick={() => open("origin")}
              aria-label={p.origin.name}
            >
              <i />
              From <span>{p.origin.name}</span>
            </button>
          </div>
          <button
            title="Save destination"
            aria-pressed={save}
            className="saveBtn"
            onClick={() =>
              p.set({
                saved: save
                  ? p.saved.filter((x) => x.name !== p.dest.name)
                  : [...p.saved, p.dest],
              })
            }
          >
            <Bookmark fill={save ? "currentColor" : "none"} />
          </button>
          <button
            title="Trip preferences"
            className="tune"
            onClick={() => open("preferences")}
          >
            <SlidersHorizontal />
          </button>
          {(result.isFetching || city.isFetching) && <i className="pending" />}
        </div>
      )}
      {(result.error || city.error) && (
        <button
          className="recovery"
          onClick={() => {
            city.refetch();
            result.refetch();
          }}
        >
          Showing previous results · Retry update
        </button>
      )}
      <div className="floatTop">
        <button className="weather" onClick={() => open("weather")}>
          {q.rain ? <CloudRain /> : <CloudSun />}
          {Math.round(q.temp)}°C{" "}
          <span>
            {q.rain
              ? "Rain"
              : p.mode === "live"
                ? weather.data?.source || "Estimate"
                : "Nagpur"}
          </span>
          <ChevronDown />
        </button>
        <button
          className="judge"
          onClick={() => navigate("/simulator?judge=1")}
        >
          <Play fill="currentColor" />
          Run Judge Demo
        </button>
      </div>
      <div className="legend">
        <span>
          <i />
          Drive
        </span>
        <span>
          <i />
          Walk
        </span>
        <span>
          <i />
          Congestion zone
        </span>
      </div>
      <AnimatePresence>
        {pick && (
          <motion.button
            className="pick pop"
            onClick={() => setPick(undefined)}
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            Tap map to set {pick === "dest" ? "destination" : "origin"} · Cancel{" "}
            <X />
          </motion.button>
        )}
      </AnimatePresence>
      {!pick && (
        <aside
          className={
            "sheet " +
            (trip ? "inTrip " : "") +
            (collapsed ? "collapsed" : snap === 2 ? "expanded" : "middle")
          }
        >
          <button
            className="grip"
            aria-label="Toggle trip panel"
            aria-expanded={!collapsed}
            onPointerDown={(e) => {
              drag.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerCancel={() => (drag.current = null)}
            onPointerUp={(e) => {
              if (drag.current == null) return;
              const delta = drag.current - e.clientY;
              drag.current = null;
              setSnap(
                Math.abs(delta) < 12 ? (snap + 1) % 3 : delta > 0 ? 2 : 0,
              );
            }}
            onClick={(e) => {
              if (e.detail === 0) setSnap((snap + 1) % 3);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") setSnap(2);
              if (e.key === "ArrowDown") setSnap(0);
            }}
          >
            <i />
            {collapsed && (
              <span>
                {trip
                  ? "Navigation"
                  : near
                    ? "Nearby slots"
                    : chosen
                      ? chosen.hub.name + " · " + chosen.total + " min"
                      : "Route options"}{" "}
                <ChevronUp />
              </span>
            )}
          </button>
          {trip ? (
            <NavigationPanel
              key={
                (trip.code || "direct") +
                JSON.stringify(trip.origin.point) +
                trip.drive.updated
              }
              trip={trip}
              result={data}
              city={c}
              replan={go}
              setPos={(point, walk, back) => move({ point, walk, back })}
              drivingOrigin={track}
              finish={() => {
                start(undefined);
                track(undefined);
                move(undefined);
              }}
            />
          ) : (
            <>
              <div className="panel results">
                <div className="discovery">
                  <div className="vehicleToggle">
                    {(["car", "bike"] as const).map((v) => (
                      <button
                        key={v}
                        aria-label={v === "car" ? "Car" : "Two-wheeler"}
                        title={v === "car" ? "Car" : "Two-wheeler"}
                        aria-pressed={p.vehicle === v}
                        onClick={() => p.set({ vehicle: v })}
                      >
                        {p.vehicle === v && (
                          <motion.span
                            className="togglePill"
                            layoutId="vehicle-pill"
                            aria-hidden="true"
                            transition={{
                              type: "spring",
                              stiffness: 520,
                              damping: 36,
                            }}
                          />
                        )}
                        {v === "car" ? <CarFront /> : <Bike />}
                      </button>
                    ))}
                  </div>
                  <button
                    className={!near ? "current animated" : ""}
                    onClick={() => nearby(false)}
                  >
                    Recommended
                    {!near && (
                      <motion.span
                        className="tabIndicator"
                        layoutId="discovery-tab"
                        aria-hidden="true"
                        transition={{
                          type: "spring",
                          stiffness: 500,
                          damping: 36,
                        }}
                      />
                    )}
                  </button>
                  <button
                    className={near ? "current animated" : ""}
                    onClick={() => nearby(true)}
                  >
                    Nearby slots
                    {near && (
                      <motion.span
                        className="tabIndicator"
                        layoutId="discovery-tab"
                        aria-hidden="true"
                        transition={{
                          type: "spring",
                          stiffness: 500,
                          damping: 36,
                        }}
                      />
                    )}
                  </button>
                </div>
                {near ? (
                  <div className="resultScroll" key={p.dest.point.join(",")}>
                    <div className="between">
                      <strong>Near {p.dest.name}</strong>
                      <select
                        aria-label="Search radius"
                        value={radius}
                        onChange={(e) => range(+e.target.value)}
                      >
                        {[300, 600, 1000, 2000, 5000, 50000].map((n) => (
                          <option key={n} value={n}>
                            {n === 50000
                              ? "Citywide"
                              : n < 1000
                                ? n + " m"
                                : n / 1000 + " km"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="nearFilters">
                      {["All", "Homes", "Free slots", "Mapped"].map((k) => (
                        <button
                          key={k}
                          className={kind === k ? "active" : ""}
                          onClick={() => filter(k)}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                    {canPreview && (
                      <div className="previewNotice">
                        <span>
                          {preview
                            ? "Demo prices and spaces · No live reports here"
                            : "No live reports here"}
                        </span>
                        <button
                          className="soft"
                          onClick={() => setExamples(!showExamples)}
                        >
                          {preview ? "Hide demo" : "Show demo"}
                        </button>
                      </div>
                    )}
                    <p className="nearInfo">
                      {found.length} sites ·{" "}
                      {inventory.length ? (
                        <>
                          {inventory.reduce((a, b) => a + b.available, 0)}{" "}
                          {p.mode === "live" && !preview
                            ? "reported"
                            : "simulated"}{" "}
                          free slots
                        </>
                      ) : (
                        "Availability unknown"
                      )}{" "}
                      · Straight-line distances
                    </p>
                    {found.length === 0 && (
                      <p>
                        No listings here. Increase the radius or switch to All.
                      </p>
                    )}
                    {found.map((x) => {
                      const m = typeof x.id === "string" ? (x as Mapped) : null,
                        h = x as Hub;
                      return (
                        <button
                          key={x.id}
                          className="nearRow"
                          onClick={() => (m ? showMap(m) : inspect(h.id))}
                        >
                          <div
                            className={
                              "pIcon " +
                              (m
                                ? "mapped"
                                : h.residential
                                  ? "residential"
                                  : "")
                            }
                          >
                            {m ? "M" : h.residential ? "H" : "P"}
                          </div>
                          <div>
                            <strong>{x.name}</strong>
                            <small>
                              {distance(x.point)} m ·{" "}
                              {m
                                ? "OSM · " + m.access
                                : h.preview
                                  ? h.residential
                                    ? "Residential · Simulated"
                                    : "Simulated lot"
                                  : h.residential
                                    ? p.mode === "live"
                                      ? "Residential · Operator"
                                      : "Residential · Demo host"
                                    : p.mode === "live"
                                      ? "Operator"
                                      : "Demo lot"}
                            </small>
                          </div>
                          <div className="right">
                            {m ? (
                              <>
                                <small>Slots unknown</small>
                                <small>Price unknown</small>
                              </>
                            ) : (
                              <>
                                <b className="green">
                                  {h.closed ? "Closed" : h.available + " free"}
                                </b>
                                <small>{money(h.price)}/hr</small>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                    <p>
                      Mapped sites have no live availability. Private and
                      residential sites require permission.
                    </p>
                  </div>
                ) : (
                  <div className="resultScroll">
                    <div className={"zone " + (!z ? "clear" : "")}>
                      {z ? <TriangleAlert /> : <Road />}
                      <div>
                        <strong>
                          {z
                            ? z.severity + " congestion in " + z.name
                            : "Outside congestion zones"}
                        </strong>
                        <small>
                          {z
                            ? "Interceptor active · Est. " +
                              z.search +
                              " min parking search"
                            : normal
                              ? "Direct route selected · Parking optional"
                              : "Parking selected · Outside congestion zones"}
                        </small>
                      </div>
                    </div>
                    <div className="comparison">
                      {d ? (
                        <button
                          className={"time " + (normal ? "selected" : "")}
                          onClick={() => setDirect(true)}
                        >
                          <span>
                            <Road /> Direct journey
                          </span>
                          <strong>
                            {d.total} <em>min</em>
                          </strong>
                          <small>
                            {Number((d.seconds / 60).toFixed(1))} drive ·{" "}
                            {d.search} search · {d.walk} walk
                          </small>
                        </button>
                      ) : (
                        <p>No direct route</p>
                      )}
                      {chosen && (
                        <button
                          className={"time park " + (!normal ? "selected" : "")}
                          onClick={() => setDirect(false)}
                        >
                          <span>
                            <img src="/icon.svg" /> ParkZen AI
                          </span>
                          <strong>
                            {chosen.total} <em>min</em>
                          </strong>
                          <small>
                            {Number((chosen.drive.seconds / 60).toFixed(1))}{" "}
                            drive · {chosen.hub.queue} park ·{" "}
                            {Number((chosen.walk.seconds / 60).toFixed(1))} walk
                          </small>
                        </button>
                      )}
                    </div>
                    {chosen && d && chosen.saved != null && (
                      <div
                        className={
                          "savings " + (chosen.saved < 0 ? "negative" : "")
                        }
                      >
                        <Clock3 />
                        <strong>
                          {chosen.saved === 0
                            ? "Same rounded time"
                            : (chosen.saved < 0 ? "Direct saves " : "Save ") +
                              Math.abs(chosen.saved) +
                              " min"}
                        </strong>
                        {chosen.saved !== 0 && (
                          <span>
                            <TrendingDown />
                            {Math.round(
                              (Math.abs(chosen.saved) /
                                Math.max(d.total, chosen.total)) *
                                100,
                            )}
                            % less time
                          </span>
                        )}
                      </div>
                    )}
                    {data.degraded && (
                      <p role="status">
                        Some live routes are unavailable. Estimated routes
                        cannot be used for live navigation.
                      </p>
                    )}
                    <div className="between sectionTitle">
                      <h3>Parking options</h3>
                      <button onClick={() => open("preferences")}>
                        {p.profile}
                        <ChevronDown />
                      </button>
                    </div>
                    {!options.length && noReports ? (
                      <button
                        className="soft w-full"
                        onClick={() => {
                          filter("All");
                          nearby(true);
                        }}
                      >
                        No live reports nearby ·{" "}
                        {examples.length
                          ? "View demo slots and prices"
                          : "View mapped parking"}
                      </button>
                    ) : (
                      !options.length && (
                        <p>
                          No open parking fits your {data.limit} m walking
                          limit. Try a different destination or change
                          preferences.
                        </p>
                      )
                    )}
                    {list.map((o) => (
                      <motion.div
                        layout="position"
                        className={
                          "option " +
                          (!normal && chosen === o ? "selected" : "")
                        }
                        key={o.hub.id}
                      >
                        <button
                          className="rowMain"
                          onClick={() => {
                            select(o.hub.id);
                            setDirect(false);
                          }}
                        >
                          <div className="pIcon">
                            {o.hub.residential ? "H" : "P"}
                          </div>
                          <div>
                            <strong>
                              {o.hub.name.replace(" Parking", "")}
                            </strong>
                            <small>
                              <Footprints />
                              {o.walk.meters} m <i />{" "}
                              <b>{o.hub.available} free</b>
                            </small>
                          </div>
                          <div className="right">
                            <strong>
                              {money(o.hub.price)}
                              <small>/hr</small>
                            </strong>
                            {o.badges[0] ? (
                              <label>{o.badges[0]}</label>
                            ) : (
                              <small>{o.total} min</small>
                            )}
                          </div>
                        </button>
                        <button
                          className="more"
                          title={"Details for " + o.hub.name}
                          onClick={() => inspect(o.hub.id)}
                        >
                          <ChevronRight />
                        </button>
                      </motion.div>
                    ))}
                    {options.length > 3 && (
                      <button
                        className="viewAll"
                        onClick={() => setVisible(!visible)}
                      >
                        {visible
                          ? "Show top three"
                          : "View all " + options.length + " options"}
                        {visible ? <ChevronUp /> : <ChevronDown />}
                      </button>
                    )}
                    <p className="fine">
                      {q.temp}°C{q.rain ? ", heavy rain" : ""} · Walking limit{" "}
                      {data.limit} m ·{" "}
                      {p.mode === "live"
                        ? (drive?.source || "Estimated") +
                          " · " +
                          (walk?.source || "") +
                          " walking"
                        : "Saturday " +
                          p.hour +
                          ":00 IST · Simulated estimates"}
                    </p>
                  </div>
                )}
                <div className="cta">
                  {near ? (
                    <>
                      <button className="primary" onClick={() => nearby(false)}>
                        {preview
                          ? "Back to live routes"
                          : "Compare parking routes"}{" "}
                        <ArrowRight />
                      </button>
                      <small>
                        Choose a listing above to inspect slots and access
                      </small>
                    </>
                  ) : (
                    <>
                      <button
                        className="primary"
                        disabled={
                          (!!drive?.estimated && p.mode === "live") ||
                          busy ||
                          !drive ||
                          result.isPlaceholderData ||
                          !!result.error ||
                          !!city.error
                        }
                        onClick={() => go(normal ? undefined : chosen)}
                      >
                        {busy ? (
                          <LoaderCircle className="spinning" />
                        ) : (
                          <Navigation fill="currentColor" />
                        )}
                        {normal
                          ? tr("Start navigation")
                          : tr("Navigate & hold")}
                        <ArrowRight />
                      </button>
                      <small>
                        {normal
                          ? "Direct travel · No parking hold"
                          : "Virtual hold for " +
                            Math.max(15, chosen.drive.minutes + 5) +
                            " min · No physical guarantee"}
                      </small>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </aside>
      )}
      {["origin", "dest"].includes(modal) && (
        <Search
          field={modal as Key}
          places={c.places}
          close={close}
          pick={() => {
            setPick(modal as Key);
            close();
          }}
          choose={(x) => choose(modal as Key, x)}
        />
      )}
      {modal === "preferences" && (
        <Modal title="Trip preferences" close={close}>
          <Preferences />
        </Modal>
      )}
      {modal === "weather" && (
        <Modal title="Travel conditions" close={close}>
          <Weather />
        </Modal>
      )}
      {mapped && (
        <Modal title={mapped.name} close={() => showMap(undefined)}>
          <p>
            OpenStreetMap · {mapped.kind} · {distance(mapped.point)} m from
            destination
          </p>
          <h4>Access · {mapped.access}</h4>
          <p>
            Mapped capacity · {mapped.capacity}. Free slots unknown. This
            listing cannot be reserved. Confirm permission and local signage
            before entry.
          </p>
          <a
            href={"https://www.openstreetmap.org/" + mapped.id}
            target="_blank"
            rel="noreferrer"
          >
            View map record
          </a>
        </Modal>
      )}
      {sample && (
        <Modal title={sample.name} close={close}>
          <p>
            Simulated {p.vehicle} parking · {distance(sample.point)} m from
            destination
          </p>
          <div className="statgrid">
            <div>
              <strong>
                {sample.available} / {sample[p.vehicle]}
              </strong>
              Free spaces
            </div>
            <div>
              <strong>{money(sample.price)}</strong>Per hour
            </div>
          </div>
          <p>
            This example cannot be booked. Its location, availability and price
            are simulated.
          </p>
        </Modal>
      )}
      {h && (
        <Details
          h={h}
          o={detailOption}
          close={close}
          go={
            !trip && detailOption
              ? (reserve) => go(detailOption, reserve)
              : undefined
          }
        />
      )}
    </main>
  );
}
