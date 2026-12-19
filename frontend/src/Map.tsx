import L from "leaflet";
import {
  MapContainer,
  Marker,
  Polyline,
  Polygon,
  TileLayer,
  CircleMarker,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { LocateFixed, Layers, Plus, Minus, Maximize2 } from "lucide-react";
import {
  type Point,
  type Hub,
  type Place,
  type Route,
  usePrefs,
  gps,
  toast,
} from "./core";
import raw from "../../data/demo_road_network.geojson?raw";
import "leaflet/dist/leaflet.css";
const streets = JSON.parse(raw).features.map((r: any) => ({
  main: r.properties.main,
  pts: r.geometry.coordinates.map(([x, y]: Point) => [y, x]),
}));
const center: Point = [21.1435, 79.084];
const grid = streets.slice(0, 72).map((s: any) => s.pts);
const at = (x: number, y: number) => grid[y + 35][x + 46];
const parks = [
  [-12, 1, -8, 5],
  [-7, 6, -4, 9],
  [-2, 3, 2, 7],
  [5, -8, 9, -5],
  [-15, -13, -11, -10],
  [-18, -4, -16, 0],
  [-7, -12, -5, -8],
  [6, 5, 10, 8],
  [3, -3, 5, -1],
  [-16, 8, -11, 12],
  [11, -6, 13, 0],
  [-24, 2, -21, 5],
  [-11, -4, -9, -2],
];
function schematic(dark: boolean) {
  const layer = L.gridLayer({ tileSize: 512, noWrap: true, keepBuffer: 1 });
  Object.assign(layer, {
    createTile: (coords: L.Coords) => {
      const el = document.createElement("canvas");
      el.width = el.height = 1024;
      const c = el.getContext("2d")!;
      c.scale(2, 2);
      const zoom = coords.z,
        k = 2 ** (zoom - 16);
      const project = (p: Point) => {
        const v = L.CRS.EPSG3857.latLngToPoint(L.latLng(p), zoom);
        return [v.x - coords.x * 512, v.y - coords.y * 512] as Point;
      };
      const bg = dark ? "#1b2939" : "#ecefed",
        road = dark ? "#394c62" : "#ffffff",
        border = dark ? "#182230" : "#dcded9";
      c.fillStyle = bg;
      c.fillRect(0, 0, 512, 512);
      function path(pts: Point[], color: string, w = 0) {
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        if (w) {
          c.strokeStyle = color;
          c.lineWidth = w;
          c.stroke();
        } else {
          c.fillStyle = color;
          c.fill();
        }
      }
      function visible(p: Point, pad = 100) {
        return (
          p[0] > -pad && p[1] > -pad && p[0] < 512 + pad && p[1] < 512 + pad
        );
      }
      // Continue the schematic beyond the downtown routing grid.
      const middle = L.CRS.EPSG3857.pointToLatLng(
        L.point(coords.x * 512 + 256, coords.y * 512 + 256),
        zoom,
      );
      const lat = (middle.lat - center[0]) * 111200,
        lon = (middle.lng - center[1]) * 103850;
      const gx = Math.round((lon * 87 + lat * 16) / 8015),
        gy = Math.round((lat * 89 - lon * 17) / 8015);
      function cell(x: number, y: number): Point {
        return project([
          center[0] + (y * 87 + x * 17 + 12 * Math.sin(x)) / 111200,
          center[1] + (x * 89 - y * 16 + 10 * Math.sin(y)) / 103850,
        ]);
      }
      const span = Math.min(125, Math.ceil(13 / k));
      if (zoom >= 13)
        for (let x = gx - span; x < gx + span; x++)
          for (let y = gy - span; y < gy + span; y++) {
            if (x >= -46 && x < 42 && y >= -35 && y < 36) continue;
            const a = cell(x, y);
            if (!visible(a, 120 * k)) continue;
            const b = cell(x + 1, y),
              d = cell(x, y + 1),
              f = cell(x + 1, y + 1);
            if ((x * 41 + y * 13) % 19 === 0)
              path([a, b, f, d], dark ? "#21493c" : "#c5e4be");
            path([a, b], road, (y % 5 === 0 ? 9 : 4) * k);
            path([a, d], road, (x % 5 === 0 ? 9 : 4) * k);
          }
      if (zoom >= 14) {
        for (let j = 0; j < 71; j++)
          for (let i = 0; i < 88; i++) {
            const p = project(grid[j][i]);
            if (!visible(p, 100 * k)) continue;
            const right = project(grid[j][i + 1]),
              up = project(grid[j + 1][i]);
            function pt(x: number, y: number): Point {
              return [
                p[0] + (right[0] - p[0]) * x + (up[0] - p[0]) * y,
                p[1] + (right[1] - p[1]) * x + (up[1] - p[1]) * y,
              ];
            }
            const seed = (i * 297 + j * 37 + i * j) % 29;
            const tint = dark
              ? "#29384d"
              : seed % 11 === 0
                ? "#f7e9df"
                : seed % 9 === 0
                  ? "#ede7f4"
                  : seed % 8 === 0
                    ? "#dae9d8"
                    : "#e0e6e6";
            const cut = 0.32 + seed / 100;
            for (const [x, y, X, Y] of [
              [0.12, 0.13, cut, 0.87],
              [cut + 0.05, 0.13, 0.88, 0.48],
              [cut + 0.05, 0.54, 0.88, 0.87],
            ])
              path([pt(x, y), pt(x, Y), pt(X, Y), pt(X, y)], tint);
          }
      }
      for (const [x, y, a, b] of parks) {
        const pts = [at(x, y), at(x, b), at(a, b), at(a, y)].map(project);
        path(pts, dark ? "#21493c" : "#c5e4be");
        const [p, q, r, s] = pts;
        for (let i = 1; i < 50; i++) {
          let u = ((i * 17) % 51) / 51,
            v = ((i * i * 13) % 53) / 53;
          c.fillStyle = dark ? "#295440" : "#b9dbb1";
          c.beginPath();
          c.arc(
            p[0] + u * (s[0] - p[0]) + v * (q[0] - p[0]),
            p[1] + u * (s[1] - p[1]) + v * (q[1] - p[1]),
            k * (3 + (i % 6)),
            0,
            7,
          );
          c.fill();
        }
        path([p, r], dark ? "#34564c" : "#ecf4dc", 2 * k);
      }
      c.lineJoin = "round";
      c.lineCap = "round";
      const river = Array.from({ length: 150 }, (_, i) =>
        project([
          21.1347 + Math.sin(i * 0.15) * 0.0008 + Math.sin(i * 0.32) * 0.00032,
          79.04 + 0.00059 * i,
        ]),
      );
      path(river, dark ? "#275579" : "#a8d9f5", 15 * k);
      const lines = streets
        .filter((s: any) => zoom >= 14 || s.main)
        .map((s: any) => ({ ...s, pts: s.pts.map(project) }));
      for (const main of [false, true])
        for (const outer of [true, false])
          for (const s of lines)
            if (s.main === main) {
              const w = Math.max(1, (main ? 10 : 4.4) * k ** 0.77);
              path(s.pts, outer ? border : road, w + (outer ? 1.7 : 0));
            }
      const rail = [at(-8, -28), at(2, -9), at(6, 0), at(8, 12), at(8, 30)].map(
        project,
      );
      path(rail, "#a5a9ae", 5 * k);
      c.setLineDash([6 * k, 5 * k]);
      path(rail, bg, 3 * k);
      c.setLineDash([]);
      function label(
        x: number,
        y: number,
        name: string,
        angle = 0,
        size = 11,
        color = dark ? "#b3c1cf" : "#7c8590",
        bold = false,
      ) {
        const p = project(at(x, y));
        if (!visible(p, 170)) return;
        c.save();
        c.translate(...p);
        c.rotate(angle);
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = (bold ? "650 " : "500 ") + size + "px Inter Variable, Arial";
        c.lineWidth = 3;
        c.strokeStyle = dark ? "#222f40" : "#ffffffdb";
        c.strokeText(name, 0, 0);
        c.fillStyle = color;
        c.fillText(name, 0, 0);
        c.restore();
      }
      if (zoom >= 14) {
        for (const [x, y, n] of [
          [-12, 0, "Amravati Road"],
          [-12, -10, "North Ambazari Road"],
          [-7, -6, "Wardha Road"],
          [3, 4, "Station Road"],
          [-4, -5, "Maharajbagh Road"],
          [8, 0, "Central Avenue"],
          [-3, 10, "Palm Road"],
          [-17, 5, "West High Court Road"],
          [6, -10, "Great Nag Road"],
        ] as const)
          label(x, y, n, -0.19);
        for (const [x, y, n] of [
          [-5, 2, "Museum Road"],
          [-15, 1, "Canal Road"],
          [5, -5, "Cotton Market Rd"],
          [-10, -7, "University Road"],
          [10, 5, "Mayo Road"],
          [0, -9, "Abhyankar Road"],
        ] as const)
          label(x, y, n, 1.39);
      }
      for (const [x, y, n] of [
        [-15, 5, "CIVIL LINES"],
        [-15, -2, "GOKULPETH"],
        [-10, -9, "RAMDASPETH"],
        [-3, -10, "DHANTOLI"],
        [7, -4, "GANESHPETH"],
        [1, 8, "MOHAN NAGAR"],
        [12, 6, "GANDHIBAGH"],
        [-20, -8, "BAJAJ NAGAR"],
        [0, 2, "SITABULDI"],
      ] as const)
        label(
          x,
          y,
          n,
          0,
          zoom >= 15 ? 13 : 10,
          dark ? "#c1cbd3" : "#818a95",
          true,
        );
      if (zoom >= 15)
        for (const [x, y, n] of [
          [-10, 3, "Maharajbagh Zoo"],
          [0, 6, "Sitabuldi Fort"],
          [-5, 7, "Zero Mile"],
          [8, 3, "Nagpur Junction"],
          [-7, -3, "University Library"],
          [-2, -6, "Yashwant Stadium"],
          [-18, -5, "Shankar Nagar"],
          [10, -8, "Nag River"],
        ] as const)
          label(
            x,
            y,
            n,
            0,
            12,
            y > 2 && x !== 8
              ? dark
                ? "#8acdaf"
                : "#387955"
              : dark
                ? "#91bbdf"
                : "#497696",
            true,
          );
      return el;
    },
  });
  return layer;
}
function Streets() {
  const map = useMap(),
    dark = usePrefs((s) => s.dark);
  useEffect(() => {
    const l = schematic(dark).addTo(map);
    return () => {
      l.remove();
    };
  }, [map, dark]);
  return null;
}
function icon(html: string, cls: string, w: number, h: number, anchor?: Point) {
  return L.divIcon({
    html,
    className: "mapIcon " + cls,
    iconSize: [w, h],
    iconAnchor: anchor || [w / 2, h / 2],
  });
}
const destIcon = icon("<span><i></i></span>", "destPin", 36, 43, [18, 41]);
const posIcon = icon(
  '<span><svg width="18" height="18" viewBox="0 0 24 24"><path fill="white" d="M12 2 22 22 12 17 2 22Z"/></svg></span>',
  "userPin",
  32,
  32,
);
type Props = {
  origin?: Point;
  dest?: Point;
  hubs?: Hub[];
  zones?: any[];
  selected?: number;
  drive?: Route;
  walk?: Route;
  direct?: Route;
  onHub?: (h: Hub) => void;
  onPoint?: (p: Point) => void;
  onGps?: (p: Place) => void;
  position?: Point;
  compact?: boolean;
  heat?: boolean;
  util?: boolean;
  vehicle?: "car" | "bike";
  children?: React.ReactNode;
  focus?: number;
  sheet?: number;
  nearby?: boolean;
  radius?: number;
  mapped?: { point: Point; name: string; id: string; access: string }[];
  onMapped?: (id: string) => void;
  all?: boolean;
};
function ParkingPins({ p }: { p: Props }) {
  const [, refresh] = useState(0);
  const map = useMapEvents({
    moveend: () => refresh((x) => x + 1),
    resize: () => refresh((x) => x + 1),
  });
  const xy = (pt: Point) => map.latLngToContainerPoint(pt);
  const size = map.getSize(),
    mobile = size.x <= 760;
  const occupied: L.Point[] = [];
  const route = [p.drive, p.walk].flatMap((r) => r?.points.map(xy) || []);
  const pins = [...(p.hubs || [])].sort(
    (a, b) =>
      Number(b.id === p.selected) - Number(a.id === p.selected) ||
      (p.dest
        ? xy(a.point).distanceTo(xy(p.dest)) -
          xy(b.point).distanceTo(xy(p.dest))
        : 0),
  );
  return (
    <>
      {pins.map((h) => {
        const pin = xy(h.point),
          center = pin.subtract([0, 23]),
          active = h.id === p.selected;
        if (
          !active &&
          (pin.x < -60 ||
            pin.x > size.x + 60 ||
            pin.y < -60 ||
            pin.y > size.y + 60)
        )
          return null;
        const offset =
          active && p.dest && xy(p.dest).distanceTo(pin) < 115
            ? xy(p.dest).x >= pin.x
              ? 1
              : -1
            : 0;
        const shift = size.x < 370 || size.y < 550 ? 53 : 34;
        center.x -= offset * shift;
        const overlaps = occupied.some(
          (t) => Math.abs(t.x - center.x) < 88 && Math.abs(t.y - center.y) < 55,
        );
        const trackDistance = route.reduce(
          (best, t, i) =>
            i
              ? Math.min(
                  best,
                  L.LineUtil.pointToSegmentDistance(pin, route[i - 1], t),
                )
              : best,
          Infinity,
        );
        const onPath = trackDistance < 48;
        const clear =
          !active &&
          (trackDistance < 13 ||
            occupied.some(
              (t) => Math.abs(t.x - pin.x) < 51 && Math.abs(t.y - pin.y) < 25,
            ));
        const obscured =
          (mobile && center.y > size.y * (p.sheet === 0 ? 0.89 : 0.46) - 34) ||
          center.y < (mobile ? 125 : 82) ||
          center.x < 40 ||
          center.x > size.x - 40;
        const nearEnd =
          p.dest && xy(p.dest).distanceTo(pin) < (mobile ? 68 : 78);
        const dot =
          !active &&
          (overlaps ||
            onPath ||
            nearEnd ||
            obscured ||
            map.getZoom() < 14.35 ||
            occupied.length >= (mobile ? 4 : 12));
        if (!dot) occupied.push(center);
        const sold = h.closed || !h.available;
        const style = sold
          ? "sold"
          : active
            ? "featured"
            : h.residential
              ? "residence"
              : "publicLot";
        const availability = h.closed
          ? "Closed"
          : !h.available
            ? "Full"
            : h.available + " free";
        const width = active ? 92 : 80;
        return (
          <Marker
            key={h.id}
            position={h.point}
            title={h.name}
            alt={h.name + " · " + availability}
            zIndexOffset={active ? 1100 : dot ? 0 : 30}
            eventHandlers={{ click: () => p.onHub?.(h) }}
            icon={
              dot
                ? icon("", "pinDot " + style + (clear ? " subtle" : ""), 13, 13)
                : icon(
                    "<b>" +
                      (h.preview ? "D" : h.residential ? "H" : "P") +
                      "</b><span>" +
                      availability +
                      "</span>",
                    "pinTag " +
                      style +
                      (offset === 1
                        ? " toLeft"
                        : offset === -1
                          ? " toRight"
                          : ""),
                    width,
                    active ? 38 : 34,
                    [width / 2 + offset * shift, active ? 44 : 40],
                  )
            }
          >
            <Tooltip direction="top" offset={[0, dot ? -9 : -44]}>
              {h.name} · {availability} · ₹{h.price}/hr
            </Tooltip>
          </Marker>
        );
      })}
    </>
  );
}
function ZoomLevel({ report }: { report: (n: number) => void }) {
  const m = useMapEvents({ zoomend: () => report(m.getZoom()) });
  useEffect(() => report(m.getZoom()), [m]);
  return null;
}
function Control(p: Props) {
  const map = useMapEvents({
    click: (e) => p.onPoint?.([e.latlng.lat, e.latlng.lng]),
  });
  const size = () => map.getContainer().getBoundingClientRect();
  const fit = () => {
    const { width: w, height: h } = size();
    const covered =
      w <= 760 && p.sheet !== undefined
        ? p.sheet === 0
          ? 56
          : h * (h < 589 ? 0.51 : 0.54)
        : 0;
    const top = h < 585 ? 83 : 125;
    if (p.nearby && p.dest) {
      map.setView(
        p.dest,
        (w <= 760 ? 14.85 : 16) -
          Math.log2(Math.max(0.6, Math.min(18, (p.radius || 1000) / 1000))),
        { animate: false },
      );
      if (w <= 760) map.panBy([0, (covered - top) / 2], { animate: false });
      else map.panBy([-Math.min(w * 0.2, 200), 0], { animate: false });
    } else if (p.all) {
      const pts = p.hubs?.map((x) => x.point) || [];
      if (pts.length > 1)
        map.fitBounds(pts, { padding: [35, 35], maxZoom: 16, animate: false });
      else map.setView(pts[0] || [21.1458, 79.0882], 14);
    } else if (p.dest && p.origin) {
      const narrow = w <= 760;
      map.fitBounds([p.origin, p.dest, ...(p.walk?.points || [])], {
        paddingTopLeft: [
          narrow ? 36 : w < 970 ? 406 : Math.min(525, w * 0.475),
          narrow
            ? Math.min(top + 44, h - covered - 82)
            : Math.min(192, h * 0.31),
        ],
        paddingBottomRight: [
          narrow ? 81 : w < 970 ? 92 : Math.min(200, w * 0.145),
          narrow ? covered + 30 : Math.min(130, h * 0.19),
        ],
        maxZoom: 16.35,
        animate: false,
      });
    } else
      map.setView(
        center,
        Math.min(15.3, Math.max(13.5, 15 + Math.log2(Math.min(w, h) / 405))),
        { animate: false },
      );
  };
  const key = JSON.stringify([
    p.origin,
    p.dest,
    p.sheet,
    p.focus,
    p.nearby,
    p.nearby ? p.radius : 0,
    p.all,
    p.all ? p.hubs?.map((h) => h.point) : [],
  ]);
  useEffect(() => {
    fit();
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      fit();
    });
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [key]);
  useEffect(() => {
    if (p.position && !map.getBounds().pad(-0.08).contains(p.position))
      map.panTo(p.position);
  }, [p.position]);
  useEffect(() => {
    const handler = () => fit();
    window.addEventListener("recenter", handler);
    return () => window.removeEventListener("recenter", handler);
  });
  return null;
}
function Zoom({
  locate,
  layer,
  layersOpen,
}: {
  locate?: () => void;
  layer: () => void;
  layersOpen: boolean;
}) {
  const map = useMap();
  return (
    <div
      className="mapTools"
      ref={(el) => {
        if (el) L.DomEvent.disableClickPropagation(el);
      }}
    >
      <button
        title="Map layers"
        className={layersOpen ? "activeTool" : ""}
        aria-expanded={layersOpen}
        onClick={layer}
      >
        <Layers />
      </button>
      <button
        title="Fit route"
        onClick={() => window.dispatchEvent(new Event("recenter"))}
      >
        <Maximize2 />
      </button>
      {locate && (
        <button title="Use GPS location" onClick={locate}>
          <LocateFixed />
        </button>
      )}
      <div>
        <button title="Zoom in" onClick={() => map.zoomIn()}>
          <Plus />
        </button>
        <button title="Zoom out" onClick={() => map.zoomOut()}>
          <Minus />
        </button>
      </div>
    </div>
  );
}
export function CityMap(p: Props) {
  const mode = usePrefs((s) => s.mode);
  const [layers, set] = useState({
    zones: true,
    parking: true,

    routes: true,
  });
  const [open, panel] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function handleOutside(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[title="Map layers"]')) return;
      if (!layerRef.current?.contains(target)) panel(false);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") panel(false);
    }
    window.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open]);
  const [base, changeBase] = useState(mode === "live" ? "Street" : "Schematic");
  const online = mode !== "offline" && base !== "Schematic";
  const sat = online && base === "Satellite";
  const load = (h: Hub) => h.occupied / (h[p.vehicle ?? "car"] || 1);
  const utilisationColor = (h: Hub) =>
    h.closed || !h[p.vehicle ?? "car"]
      ? "#7c8999"
      : load(h) >= 0.85
        ? "#d64a41"
        : load(h) >= 0.7
          ? "#d18c13"
          : "#069f70";
  const [zoom, zoomTo] = useState(15);
  return (
    <div className="mapwrap">
      <MapContainer
        center={center}
        zoom={15}
        zoomSnap={0.05}
        zoomDelta={0.5}
        minZoom={4}
        maxZoom={19}
        fadeAnimation={false}
        zoomControl={false}
        attributionControl={false}
        preferCanvas={!!p.compact}
        style={{ height: "100%", width: "100%" }}
      >
        <Control {...p} />
        <ZoomLevel report={zoomTo} />
        {online ? (
          <TileLayer
            key={base}
            maxNativeZoom={sat ? 18 : 19}
            url={
              sat
                ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                : "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            }
            eventHandlers={{
              tileerror: () => {
                changeBase("Schematic");
                toast("Map tiles unavailable. Showing schematic.");
              },
            }}
          />
        ) : (
          <Streets />
        )}
        {layers.zones &&
          p.zones?.map((z) => (
            <Polygon
              className="marketZone"
              key={z.id}
              positions={z.geometry.coordinates[0].map(([x, y]: Point) => [
                y,
                x,
              ])}
              pathOptions={{
                color: z.index >= 75 ? "#ed5554" : "#f49635",
                dashArray: "7 6",
                weight: 2.5,
                fillOpacity: 0.2,
              }}
              interactive={false}
            />
          ))}
        {layers.routes && p.direct && (
          <Polyline
            positions={p.direct.points}
            pathOptions={{
              color: "#ed6a60",
              weight: 4,
              dashArray: "7 9",
              opacity: 0.8,
            }}
          />
        )}
        {layers.routes && p.drive && (
          <>
            <Polyline
              positions={p.drive.points}
              pathOptions={{ color: "white", weight: 11 }}
            />
            <Polyline
              positions={p.drive.points}
              pathOptions={{ color: "#2469f3", weight: 7, interactive: false }}
            />
          </>
        )}
        {layers.routes && p.drive && (
          <Polyline
            className="driveFlow"
            positions={p.drive.points}
            interactive={false}
            pathOptions={{ color: "#a3d6ff", weight: 3, dashArray: "4 46" }}
          />
        )}
        {layers.routes && p.walk && (
          <>
            <Polyline
              positions={p.walk.points}
              pathOptions={{ color: "white", weight: 9 }}
            />
            <Polyline
              className="walkFlow"
              positions={p.walk.points}
              pathOptions={{ color: "#009f70", weight: 5, dashArray: "4 9" }}
            />
          </>
        )}
        {layers.parking &&
          p.mapped?.map((h) => (
            <CircleMarker
              key={h.id}
              center={h.point}
              radius={zoom < 14 ? 4 : 8}
              pathOptions={{
                color: "#fff",
                fillColor: ["yes", "public", "permissive"].includes(h.access)
                  ? "#7250ca"
                  : "#76543f",
                fillOpacity: 1,
                weight: 2,
              }}
              eventHandlers={{ click: () => p.onMapped?.(h.id) }}
              bubblingMouseEvents={false}
            >
              <Tooltip>
                {h.name} · {h.access} · availability unknown
              </Tooltip>
            </CircleMarker>
          ))}
        {layers.parking && !p.compact && !p.heat && !p.util && (
          <ParkingPins p={p} />
        )}
        {layers.parking &&
          (p.compact || p.heat || p.util) &&
          p.hubs?.map((h) =>
            p.heat ||
            p.util ||
            (!p.compact && zoom < 14.5 && h.id !== p.selected) ? (
              <CircleMarker
                key={h.id}
                center={h.point}
                eventHandlers={{ click: () => p.onHub?.(h) }}
                bubblingMouseEvents={false}
                radius={p.heat ? 16 + h.incoming * 2 : p.util ? 9 : 5}
                pathOptions={{
                  weight: 1,
                  color: p.util
                    ? utilisationColor(h)
                    : h.available < 10
                      ? "#e6504d"
                      : "#069f70",
                  fillOpacity: p.heat ? 0.32 : 0.8,
                }}
              >
                <Tooltip>
                  {h.name} · {h.closed ? "Closed" : h.available + " free"}
                  {p.util && !!h[p.vehicle ?? "car"]
                    ? " · " + Math.round(load(h) * 100) + "% occupied"
                    : ""}
                </Tooltip>
              </CircleMarker>
            ) : (
              <Marker
                key={h.id}
                position={h.point}
                title={h.name}
                zIndexOffset={h.id === p.selected ? 800 : 10}
                eventHandlers={{ click: () => p.onHub?.(h) }}
                icon={icon(
                  (h.residential ? "<b>H</b>" : "<b>P</b>") +
                    (p.compact
                      ? ""
                      : h.closed
                        ? "Shut"
                        : !h.available
                          ? "Full"
                          : h.available + " free"),
                  "lot " +
                    (h.residential ? "homeLot " : "") +
                    (p.compact ? "mini " : "") +
                    (h.closed || !h.available
                      ? "full"
                      : h.id === p.selected
                        ? "chosen"
                        : ""),
                  p.compact ? 22 : 64,
                  p.compact ? 22 : 33,
                  p.compact ? undefined : [32, 39],
                )}
              >
                <Tooltip>
                  {h.name} · {h.available} free
                </Tooltip>
              </Marker>
            ),
          )}
        {p.origin && (
          <Marker
            position={p.position || p.origin}
            icon={posIcon}
            zIndexOffset={1200}
          />
        )}
        {p.dest && (
          <Marker position={p.dest} icon={destIcon} zIndexOffset={900} />
        )}
        {p.children}
        {!p.compact && (
          <Zoom
            layersOpen={open}
            layer={() => panel(!open)}
            locate={p.onGps ? () => gps(p.onGps!) : undefined}
          />
        )}
      </MapContainer>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={layerRef}
            className="layerBox pop"
            initial={{ opacity: 0, x: 10, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 8, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
          {mode === "offline" ? (
            <small>Satellite requires internet</small>
          ) : (
            <>
              <strong>Map style</strong>
              {["Satellite", "Street", "Schematic"].map((x) => (
                <label key={x}>
                  <input
                    type="radio"
                    name="style"
                    checked={base === x}
                    onChange={() => {
                      changeBase(x);
                      panel(false);
                    }}
                  />
                  {x}
                </label>
              ))}
              <hr />
            </>
          )}
          {Object.entries(layers).map(([k, v]) =>
            k === "osm" && mode === "offline" ? null : (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={v}
                  onChange={() => set({ ...layers, [k]: !v })}
                />
                {k === "osm" ? "OpenStreetMap" : k}
              </label>
            ),
          )}
          </motion.div>
        )}
      </AnimatePresence>
      <small className="attribution">
        {p.mapped && (
          <a href="https://www.openstreetmap.org/copyright" target="_blank">
            Parking © OSM ·{" "}
          </a>
        )}
        {sat ? (
          <a
            href="https://goto.arcgisonline.com/maps/World_Imagery"
            target="_blank"
          >
            Esri · Vantor, Earthstar Geographics & partners
          </a>
        ) : online ? (
          <a href="https://www.openstreetmap.org/copyright" target="_blank">
            © OpenStreetMap contributors
          </a>
        ) : (
          "Nagpur · Schematic map"
        )}
      </small>
    </div>
  );
}
