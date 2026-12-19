import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  Map as MapIcon,
  ChartNoAxesCombined,
  Warehouse,
  Landmark,
  Moon,
  Sun,
  ChevronDown,
  UserRound,
  Check,
} from "lucide-react";
import { ApiConfigurationError, base, qc, usePrefs, useData, toast } from "./core";
import Driver from "./Driver";
import { Profile, Login } from "./Panels";
import "@fontsource-variable/inter";
import "./style.css";
import "./nearby.css";
import "./mobility.css";
const Simulator = lazy(() => import("./Simulator"));
const Console = lazy(() => import("./Console"));
const modes = { demo: "Demo", offline: "Offline demo", live: "Live" };
function App() {
  const p = usePrefs(),
    [profile, show] = useState(false),
    [menu, open] = useState(false),
    [msg, set] = useState("");
  const actionsRef = useRef<HTMLDivElement>(null);
  const health = useData("health");
  const loc = useLocation();
  useEffect(() => {
    if (!menu) return;
    function handleOutside(e: PointerEvent) {
      if (!actionsRef.current?.contains(e.target as Node)) open(false);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") open(false);
    }
    window.addEventListener("pointerdown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("pointerdown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [menu]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", p.dark);
  }, [p.dark]);
  useEffect(() => {
    if (health.data && !health.data.demo && p.mode !== "live") {
      delete sessionStorage.trip;
      p.set({ mode: "live" });
    }
  }, [health.data]);
  useEffect(() => {
    function resetPeer(event: StorageEvent) {
      if (
        event.key === "parkflow-demo-reset" &&
        usePrefs.getState().mode !== "live"
      ) {
        delete sessionStorage.trip;
        location.reload();
      }
    }
    window.addEventListener("storage", resetPeer);
    let timer: number;
    function notify(e: Event) {
      set((e as CustomEvent).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => set(""), 4000);
    }
    window.addEventListener("toast", notify);
    return () => {
      window.removeEventListener("storage", resetPeer);
      window.removeEventListener("toast", notify);
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!health.isSuccess) return;
    let ws: WebSocket,
      stop = false,
      retry: number;
    function connect() {
      const url = (base || location.origin).replace(/^http/, "ws");
      ws = new WebSocket(
        url + "/ws/" + (sessionStorage.trip ? "navigation" : "parking"),
      );
      ws.onmessage = () =>
        qc.invalidateQueries({
          predicate: (q) =>
            q.queryKey[0] !== "health" && q.queryKey[0] !== "weather",
        });
      ws.onclose = () => {
        if (!stop) retry = window.setTimeout(connect, 2500);
      };
    }
    connect();
    return () => {
      stop = true;
      ws.close();
      clearTimeout(retry);
    };
  }, [health.isSuccess]);
  const demo = p.mode !== "live" && health.data?.demo !== false,
    role = sessionStorage.role;
  return (
    <>
      <header>
        <NavLink className="brand" to="/">
          <img src="/icon.svg" />
          ParkZen <b>AI</b>
        </NavLink>
        <nav>
          {(
            [
              ["/", "Driver map", MapIcon],
              ["/simulator", "Impact simulator", ChartNoAxesCombined],
              ["/operator", "Operator", Warehouse],
              ["/admin", "City admin", Landmark],
            ] as const
          )
            .filter(
              (_, i) =>
                i < 2 ||
                demo ||
                role === "admin" ||
                (role === "operator" && i === 2),
            )
            .map(([to, label, Icon]) => (
              <NavLink key={to} to={to}>
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        className="navPill"
                        layoutId="nav-pill"
                        aria-hidden="true"
                        transition={{
                          type: "spring",
                          stiffness: 480,
                          damping: 36,
                        }}
                      />
                    )}
                    <Icon />
                    <span>{label}</span>
                  </>
                )}
              </NavLink>
            ))}
        </nav>
        <div className="actions" ref={actionsRef}>
          <button
            className={"mode " + p.mode}
            aria-expanded={menu}
            aria-haspopup="menu"
            onClick={() => open(!menu)}
          >
            <i />
            {modes[p.mode]}
            <ChevronDown />
          </button>
          <AnimatePresence>
            {menu && (
              <motion.div
                className="pop menu"
                initial={{ opacity: 0, y: -8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {(Object.keys(modes) as (keyof typeof modes)[])
                  .filter((k) => health.data?.demo || k === "live")
                  .map((k) => (
                    <button
                      key={k}
                      aria-pressed={k === p.mode}
                      onClick={() => {
                        open(false);
                        if (sessionStorage.trip)
                          return toast("End navigation before switching mode.");
                        p.set({ mode: k });
                        qc.clear();
                        location.assign("/");
                      }}
                    >
                      {modes[k]}
                      {k === p.mode && <Check />}
                    </button>
                  ))}
              </motion.div>
            )}
          </AnimatePresence>
          <button
            className="theme"
            title="Toggle theme"
            onClick={() => p.set({ dark: !p.dark })}
          >
            {p.dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="avatar"
            title="Driver profile"
            onClick={() => show(true)}
          >
            <UserRound />
          </button>
        </div>
      </header>
      {health.error ? (
        <div className="center failed" role="alert">
          <MapIcon />
          <h2>Connection lost</h2>
          <p>
            {health.error instanceof ApiConfigurationError
              ? health.error.message
              : "Check that the ParkZen service is running, then reconnect."}
          </p>
          <button className="soft" onClick={() => health.refetch()}>
            Reconnect
          </button>
        </div>
      ) : !health.data ? (
        <div className="skeleton" role="status" aria-label="Loading ParkZen" />
      ) : !demo && !sessionStorage.pfToken ? (
        <Login demo={health.data.demo} />
      ) : (
        <Suspense fallback={<div className="skeleton" />}>
          <Routes location={loc}>
            <Route path="/" element={<Driver />} />
            <Route path="/simulator" element={<Simulator />} />
            <Route
              path="/operator"
              element={
                demo || role === "admin" || role === "operator" ? (
                  <Console key="operator" admin={false} />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="/admin"
              element={
                demo || role === "admin" ? (
                  <Console key="admin" admin />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="*"
              element={
                <div className="center">
                  <h2>Page not found</h2>
                  <NavLink to="/">Return to driver map</NavLink>
                </div>
              }
            />
          </Routes>
          {profile && <Profile close={() => show(false)} />}
        </Suspense>
      )}
      <AnimatePresence>
        {msg && (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {msg}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <MotionConfig reducedMotion="user">
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </MotionConfig>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js");
