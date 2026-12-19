import { memo, useEffect, useRef } from "react";
import type { Point } from "./core";
import { segmentIndex, type Run, type Side } from "./metrics";
import raw from "../../data/demo_road_network.geojson?raw";
const streets = JSON.parse(raw).features.map((f: any) => ({
  main: f.properties.main as boolean,
  pts: f.geometry.coordinates.map(([x, y]: Point) => [y, x]) as Point[],
}));
type XY = [number, number];
type Props = {
  run: Run;
  side: Side;
  minute: { current: number };
  zoom: number;
  playing: boolean;
  sample: number;
};
type Link = { a: XY; b: XY; count: number; peak: number };
function prepare(run: Run, side: Side, w: number, h: number, zoom: number) {
  const scale = (Math.min(h, w) / 2950) * zoom;
  const project = ([lat, lon]: Point): XY => [
    w / 2 + (lon - run.destination[1]) * 103850 * scale,
    h / 2 - (lat - run.destination[0]) * 111200 * scale,
  ];
  const links = new Map<string, Link>();
  const buckets = new Map<string, number>();
  const trips = run[side].map((tr) => ({
    tr,
    legs: tr.legs.map((leg) => {
      const pts = leg.points.map(project);
      const edges = leg.walking
        ? []
        : pts.slice(1).map((b, i) => {
            const a = pts[i],
              key = a + "|" + b;
            let link = links.get(key);
            if (!link) {
              link = { a, b, count: 0, peak: 0 };
              links.set(key, link);
            }
            const bin = key + "@" + Math.floor(leg.times![i]);
            const volume = (buckets.get(bin) || 0) + 1;
            buckets.set(bin, volume);
            link.peak = Math.max(volume, link.peak);
            return link;
          });
      return { leg, pts, edges };
    }),
  }));
  return { trips, links, lots: run.lots.map(project), project, scale };
}
type Scene = ReturnType<typeof prepare>;
function base(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  run: Run,
  w: number,
  h: number,
) {
  const { project, scale } = scene;
  ctx.fillStyle = "#101f30";
  ctx.fillRect(0, 0, w, h);
  const line = (pts: Point[]) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = project(p);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
  };
  for (const [i, j, n, m] of [
    [-12, 1, 4, 4],
    [-7, 6, 3, 3],
    [-2, 3, 4, 4],
    [5, -8, 4, 3],
    [6, 5, 4, 3],
    [11, -6, 2, 6],
    [-7, -12, 2, 4],
    [-18, -4, 3, 4],
    [-16, 8, 5, 4],
    [15, 2, 4, 5],
    [-22, -9, 3, 6],
  ]) {
    const p = (dx: number, dy: number) => streets[35 + j + dy].pts[46 + i + dx];
    line([p(0, 0), p(n, 0), p(n, m), p(0, m)]);
    ctx.fillStyle = "#153e40";
    ctx.fill();
  }
  for (const street of streets) {
    line(street.pts);
    ctx.strokeStyle = street.main ? "#40556b" : "#26394d";
    ctx.lineWidth = street.main
      ? Math.max(2.2, scale * 17)
      : Math.max(1, scale * 7);
    ctx.stroke();
  }
  line(run.zone.geometry.coordinates[0].map(([x, y]: Point) => [y, x]));
  ctx.fillStyle = "#fc62533b";
  ctx.fill();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = "#ff9085";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);
}
export function camera(run: Run, t: number) {
  const elapsed = Math.max(0, t - (run.config.simultaneous ? 0 : 26));
  const u = Math.min(
    1,
    elapsed /
      (9 * (1 + 0.12 * run.config.traffic) * (run.config.rain ? 1.25 : 1)),
  );
  return 1 + 1.45 * u * u * (3 - 2 * u);
}
function draw(
  c: CanvasRenderingContext2D,
  scene: Scene,
  r: Run,
  side: Side,
  t: number,
  w: number,
  h: number,
  focus: number,
) {
  c.clearRect(0, 0, w, h);
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(focus, focus);
  c.translate(-w / 2, -h / 2);
  const size = Math.pow(focus, 0.74);
  const smart = side === "parkflow",
    color = smart ? "#37f4bc" : "#ff997d",
    final = t >= r.duration;
  const inbound = r.lots.map(() => 0),
    parked = [...r.initial];
  const active: Link[] = [];
  const cars: {
    x: number;
    y: number;
    angle: number;
    walking: boolean;
    waiting: boolean;
  }[] = [];
  for (const { tr, legs } of scene.trips) {
    if (tr.parked != null && tr.parked <= t) parked[tr.hub!]++;
    if (t < tr.start || t >= tr.end) continue;
    for (const { leg, pts, edges } of legs) {
      if (t >= leg.end) continue;
      const times = leg.times!,
        waiting = t < leg.start;
      if (pts.length < 2) continue;
      const k = segmentIndex(times, t),
        a = pts[k],
        b = pts[k + 1];
      const f = waiting ? 0 : (t - times[k]) / (times[k + 1] - times[k]);
      const x = a[0] + (b[0] - a[0]) * f,
        y = a[1] + (b[1] - a[1]) * f;
      if (!waiting && !leg.walking) {
        const link = edges[k];
        if (!link.count++) active.push(link);
        if (leg.target != null && leg.target >= 0) inbound[leg.target]++;
        c.beginPath();
        for (let j = Math.max(0, k - 2); j <= k; j++) c.lineTo(...pts[j]);
        c.lineTo(x, y);
        c.strokeStyle = smart ? "#1addac68" : "#ff825859";
        c.lineWidth = 2.2 / size;
        c.stroke();
      }
      cars.push({
        x,
        y,
        angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
        walking: leg.walking,
        waiting,
      });
      break;
    }
  }
  c.lineCap = "round";
  for (const link of final ? scene.links.values() : active) {
    const load = final ? link.peak : link.count;
    link.count = 0;
    if (load < 3) continue;
    c.beginPath();
    c.moveTo(...link.a);
    c.lineTo(...link.b);
    c.strokeStyle = load >= 6 ? "#ff4343" : "#ffc043";
    c.globalAlpha = 0.44;
    c.lineWidth = 17 / size;
    c.stroke();
    c.globalAlpha = 1;
    c.lineWidth = (load >= 6 ? 10 : 8) / size;
    c.stroke();
  }
  const markerSize = Math.min(10, Math.max(6, scene.scale * 76));
  for (const v of cars) {
    c.save();
    c.translate(v.x, v.y);
    c.rotate(v.angle);
    c.scale(1 / size, 1 / size);
    c.fillStyle = v.waiting ? "#ffd477" : v.walking ? "#76bdff" : color;
    c.strokeStyle = "#091b32";
    c.lineWidth = 1;
    c.beginPath();
    if (v.walking || v.waiting) c.arc(0, 0, 2.8, 0, 7);
    else c.roundRect(-markerSize / 2, -2.8, markerSize, 5.6, 1.8);
    c.fill();
    c.stroke();
    if (!v.walking && !v.waiting) {
      c.fillStyle = "#13293b";
      c.fillRect(0.15, -1.9, 1.7, 3.8);
      c.fillStyle = "#fff";
      c.fillRect(markerSize / 2 - 1, -1.5, 1, 3);
    }
    c.restore();
  }
  const radius = Math.max(6, Math.min(10, scene.scale * 64));
  c.font = "bold " + Math.max(9, radius + 1) + "px sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  scene.lots.forEach(([x, y], j) => {
    c.save();
    c.translate(x, y);
    c.scale(1 / size, 1 / size);
    x = 0;
    y = 0;
    const closed = r.config.closure && j === (r.config.facility ?? 0) && t >= 4;
    const fill = parked[j] / r.capacity[j];
    if (inbound[j] && !closed && smart) {
      c.beginPath();
      c.arc(
        x,
        y,
        radius + 4 + Math.min(10, inbound[j] * 0.55) + Math.sin(t * 5) * 2,
        0,
        7,
      );
      c.fillStyle = "#13eab934";
      c.fill();
    }
    c.beginPath();
    c.arc(x, y, radius, 0, 7);
    c.fillStyle = closed ? "#b63838" : "#112235";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#677d94";
    c.stroke();
    c.beginPath();
    c.arc(x, y, radius, -Math.PI / 2, (2 * fill - 0.5) * Math.PI);
    c.strokeStyle =
      closed || fill >= 1 ? "#ff6b61" : fill >= 0.85 ? "#ffbe43" : "#63e9ca";
    c.stroke();
    c.fillStyle = "white";
    c.fillText(closed ? "×" : String(j + 1), x, y + 0.6);
    c.restore();
  });
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(1 / size, 1 / size);
  c.rotate(Math.PI / 4);
  c.fillStyle = "#fff";
  c.fillRect(-4, -4, 8, 8);
  c.restore();
  c.restore();
  const meters = scene.scale * focus > 0.22 ? 200 : 500;
  const length = scene.scale * focus * meters;
  c.fillStyle = "#baccdb";
  c.fillRect(16, h - 15, length, 1.5);
  c.font = "600 10px sans-serif";
  c.textAlign = "center";
  c.fillText(meters + " m", 16 + length / 2, h - 21);
}
export const TrafficMap = memo(function TrafficMap({
  run,
  side,
  minute,
  zoom,
  playing,
  sample,
}: Props) {
  const backdrop = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null);
  const paint = useRef<() => void>(() => {});
  useEffect(() => {
    const canvas = overlay.current!,
      bg = backdrop.current!;
    const resize = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(2, devicePixelRatio);
      if (!w || !h) return;
      for (const el of [canvas, bg]) {
        const density = el === bg && !zoom ? 2 : dpr;
        el.width = Math.round(w * density);
        el.height = Math.round(h * density);
        el.getContext("2d")!.scale(density, density);
      }
      const scene = prepare(run, side, w, h, zoom || 1);
      base(bg.getContext("2d")!, scene, run, w, h);
      const ctx = canvas.getContext("2d")!;
      paint.current = () => {
        const focus = zoom ? 1 : camera(run, minute.current);
        bg.style.transform = "scale(" + focus + ")";
        draw(ctx, scene, run, side, minute.current, w, h, focus);
      };
      paint.current();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [run, side, minute, zoom]);
  useEffect(() => {
    if (!playing) {
      paint.current();
      return;
    }
    let id = 0;
    function frame() {
      paint.current();
      id = requestAnimationFrame(frame);
    }
    frame();
    return () => cancelAnimationFrame(id);
  }, [playing, run]);
  useEffect(() => {
    if (!playing) paint.current();
  }, [sample, playing]);
  return (
    <div
      className="traffic-scene"
      role="img"
      aria-label={side + " traffic on the Sitabuldi demo roads"}
    >
      <canvas ref={backdrop} />
      <canvas ref={overlay} />
      <div className="race-district">SITABULDI</div>
    </div>
  );
});
