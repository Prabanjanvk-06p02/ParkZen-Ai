import { create } from "zustand";
import { persist } from "zustand/middleware";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import places from "../../data/destinations.json";
export type Point = [number, number];
export type Place = { name: string; point: Point };
export type Hub = {
  id: number;
  name: string;
  available: number;
  price: number;
  closed: boolean;
  occupied: number;
  point: Point;
  area: string;
  car: number;
  bike: number;
  queue: number;
  [key: string]: any;
};
export type Route = {
  points: Point[];
  meters: number;
  minutes: number;
  source: string;
  steps: string[];
  exposure: number;
  [key: string]: any;
};
export type Option = {
  hub: Hub;
  drive: Route;
  walk: Route;
  total: number;
  score: number;
  forecast: any;
  saved: number | null;
  badges: string[];
  eta: string;
  parts: Record<string, number>;
  penalty: number;
  seconds: number;
  weights: Record<string, number>;
  penalties: Record<string, number>;
};
export type Mapped = {
  id: string;
  name: string;
  point: Point;
  access: string;
  capacity: string;
  kind: string;
};
export type City = {
  mapped: Mapped[];
  zones: any[];
  rules: any[];
  places: Place[];
  hubs: Hub[];
  settings: any;
  bookings: any[];
};
export type Result = {
  faster: "direct" | "parking" | "tie" | "unavailable";
  held_route?: Option;
  path_blocked: boolean;
  degraded: boolean;
  rejected: Record<string, number>;
  zone: any;
  direct: Route;
  options: Option[];
  limit: number;
  ms: number;
};
export type Prefs = {
  vehicle: "car" | "bike";
  mode: "demo" | "offline" | "live";
  profile: string;
  temp: number;
  rain: boolean;
  limit: number;
  access: boolean;
  short: boolean;
  elderly: boolean;
  children: boolean;
  covered: boolean;
  luggage: boolean;
  hour: number;
  lang: string;
  dark: boolean;
  voice: boolean;
  notifications: boolean;
  plate: string;
  saved: Place[];
  recent: Place[];
  origin: Place;
  dest: Place;
};
export const defaults: Prefs = {
  vehicle: "car",
  mode: "demo",
  profile: "Balanced",
  temp: 32,
  rain: false,
  limit: 800,
  access: false,
  short: false,
  elderly: false,
  children: false,
  covered: false,
  luggage: false,
  hour: 18,
  lang: "English",
  dark: false,
  voice: false,
  notifications: true,
  plate: "",
  saved: [],
  recent: [],
  origin: places[8] as Place,
  dest: places[0] as Place,
};
type Store = Prefs & { set: (s: Partial<Prefs>) => void };
export const usePrefs = create<Store>()(
  persist((set) => ({ ...defaults, set }), {
    name: "parkflow-preferences",
    partialize: (s) => ({
      ...s,
      origin: defaults.origin,
      dest: defaults.dest,
      recent: s.recent.filter((x) => !x.name.includes("GPS")),
    }),
  }),
);
export const qc = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 12000, refetchOnWindowFocus: false },
  },
});
export const base = (import.meta.env.VITE_API_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/api$/, "");
export class ApiConfigurationError extends Error {}
export async function api<T = any>(
  path: string,
  body?: any,
  method = body === undefined ? "GET" : "POST",
  role = "driver",
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(base + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Role": role,
      "X-Mode": usePrefs.getState().mode,
      Authorization: "Bearer " + (sessionStorage.pfToken || ""),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal || AbortSignal.timeout(30000),
  });
  const value = await res.json().catch(() => null);
  if (
    path === "health" &&
    (res.status === 404 ||
      (res.ok && (value?.ok !== true || typeof value?.demo !== "boolean")))
  )
    throw new ApiConfigurationError(
      "ParkZen could not find its API. Check VITE_API_URL and redeploy the frontend.",
    );
  if (res.status === 401 && sessionStorage.pfToken) {
    delete sessionStorage.pfToken;
    delete sessionStorage.role;
    delete sessionStorage.trip;
    location.reload();
  }
  if (!res.ok || value === null)
    throw Error(
      Array.isArray(value?.detail)
        ? value.detail[0].msg
        : value?.detail || "Cannot reach ParkZen. Check the local service.",
    );
  return value;
}
export function useData<T = any>(
  path: string,
  role = "driver",
  enabled = true,
) {
  const mode = usePrefs((p) => p.mode);
  return useQuery<T>({
    refetchInterval:
      path === "weather"
        ? 600000
        : path.startsWith("reservations/")
          ? 10000
          : false,
    queryKey: [path, role, mode],
    enabled,
    queryFn: ({ signal }) => api(path, undefined, "GET", role, signal),
  });
}
export function useTick(on = true, ms = 1000) {
  const [t, set] = useState(Date.now);
  useEffect(() => {
    if (on) {
      const id = setInterval(() => set(Date.now()), ms);
      return () => clearInterval(id);
    }
  }, [on, ms]);
  return t;
}
export function useDebounced<T>(val: T, ms = 200) {
  const [v, set] = useState(val);
  useEffect(() => {
    const id = setTimeout(() => set(val), ms);
    return () => clearTimeout(id);
  }, [val, ms]);
  return v;
}
export const toast = (message: string) =>
  window.dispatchEvent(new CustomEvent("toast", { detail: message }));
export const fail = (e: Error) => toast(e.message || "Request failed");
export async function change(
  path: string,
  data = {},
  method = "POST",
  role = "driver",
) {
  const res = await api(path, data, method, role);
  qc.invalidateQueries();
  return res;
}
export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export const india = (t: number) =>
  new Date(t * 1000).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
export const duration = (s: number) =>
  Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
export function interpolate(pts: Point[], progress: number): Point {
  const index = Math.max(0, Math.min(1, progress)) * (pts.length - 1),
    i = Math.floor(index),
    p = pts[i],
    q = pts[i + 1] || p;
  return [
    p[0] + (index - i) * (q[0] - p[0]),
    p[1] + (index - i) * (q[1] - p[1]),
  ];
}
const labels: Record<string, string[]> = {
  "Navigate & hold": ["नेविगेट करें और जगह रोकें", "मार्ग सुरू करा व जागा धरा"],
  "Check in": ["पार्किंग में प्रवेश", "पार्किंग प्रवेश"],
  "Walk to destination": ["गंतव्य तक पैदल जाएँ", "गंतव्यापर्यंत चालत जा"],
  "Return to vehicle": ["वाहन पर लौटें", "वाहनाकडे परत जा"],
  "Check out": ["पार्किंग से निकलें", "पार्किंगमधून बाहेर पडा"],
  "Drive to": ["यहाँ जाएँ", "येथे जा"],
  "Parking closed": ["पार्किंग बंद है", "पार्किंग बंद आहे"],
  available: ["उपलब्ध", "उपलब्ध"],
  "Start navigation": ["नेविगेशन शुरू करें", "मार्ग सुरू करा"],
};
export function tr(key: string) {
  const i = ["हिन्दी", "मराठी"].indexOf(usePrefs.getState().lang);
  return labels[key]?.[i] || key;
}
export function say(text: string) {
  const p = usePrefs.getState();
  if (p.voice && "speechSynthesis" in window) {
    const s = new SpeechSynthesisUtterance(text);
    s.lang =
      p.lang === "मराठी" ? "mr-IN" : p.lang === "हिन्दी" ? "hi-IN" : "en-IN";
    speechSynthesis.cancel();
    speechSynthesis.speak(s);
  }
}
export function gps(success: (p: Place) => void) {
  if (!navigator.geolocation) {
    toast("GPS unavailable. Choose a point on the map.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords }) =>
      success({
        name: "Current GPS location",
        point: [coords.latitude, coords.longitude],
      }),
    () => toast("Location unavailable. Pick an origin on the map."),
    { timeout: 8000 },
  );
}
