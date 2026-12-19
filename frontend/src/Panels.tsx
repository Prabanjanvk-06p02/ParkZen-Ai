import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X, Leaf, RotateCcw, Trash2 } from "lucide-react";
import { usePrefs, useData, defaults, api, fail, india } from "./core";
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="body">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Weather() {
  const p = usePrefs(),
    weather = useData("weather", "driver", p.mode === "live");
  return p.mode === "live" ? (
    <p>
      {weather.data?.source} · {weather.data?.temp}°C ·{" "}
      {weather.data?.rain ? "Heavy rain" : "No heavy rain reported"}
    </p>
  ) : (
    <>
      <p>Simulated Nagpur weather and departure time</p>
      <label>
        Temperature · {p.temp}°C
        <input
          type="range"
          min={16}
          max={47}
          value={p.temp}
          style={{ "--pct": `${((p.temp - 16) / 31) * 100}%` } as CSSProperties}
          onChange={(e) => p.set({ temp: +e.target.value })}
        />
      </label>
      <label>
        Saturday · {p.hour}:00 IST
        <input
          type="range"
          min={0}
          max={23}
          value={p.hour}
          style={{ "--pct": `${(p.hour / 23) * 100}%` } as CSSProperties}
          onChange={(e) => p.set({ hour: +e.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={p.rain}
          onChange={(e) => p.set({ rain: e.target.checked })}
        />{" "}
        Heavy rainfall
      </label>
      <p>
        Weather limits walking to{" "}
        {p.rain ? 250 : p.temp > 38 ? 350 : p.temp >= 30 ? 600 : 800} m. Your
        personal limit may be shorter.
      </p>
    </>
  );
}
export function Preferences() {
  const p = usePrefs();
  return (
    <>
      <label>
        Rank by
        <select
          value={p.profile}
          onChange={(e) => p.set({ profile: e.target.value })}
        >
          {[
            "Balanced",
            "Fastest",
            "Cheapest",
            "Less walking",
            "Avoid traffic",
            "Accessible",
          ].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label>
        Walking limit · {p.limit} m
        <input
          type="range"
          min={100}
          max={1000}
          step={50}
          value={p.limit}
          style={{ "--pct": `${((p.limit - 100) / 900) * 100}%` } as CSSProperties}
          onChange={(e) => p.set({ limit: +e.target.value })}
        />
      </label>
      {Object.entries({
        short: "Avoid long walks",
        elderly: "Elderly passengers",
        children: "Travelling with children",
        luggage: "Shopping bags or luggage",
        access: "Wheelchair-accessible parking",
        covered: "Prefer covered parking",
        voice: "Voice guidance",
        notifications: "Speak route updates",
        dark: "Dark theme",
      }).map(([k, text]) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={!!p[k as keyof typeof p]}
            onChange={(e) => p.set({ [k]: e.target.checked })}
          />
          {text}
        </label>
      ))}
      <p>Walking paths have no verified accessibility or shade data.</p>
      <label>
        Guidance language
        <select
          value={p.lang}
          onChange={(e) => p.set({ lang: e.target.value })}
        >
          {["English", "हिन्दी", "मराठी"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <Weather />
    </>
  );
}
export function Profile({ close }: { close: () => void }) {
  const p = usePrefs(),
    profile = useData("profile"),
    [confirm, set] = useState(false);
  const total =
    profile.data?.rewards.reduce((a: number, b: any) => a + b.points, 0) || 0;
  const walks =
    profile.data?.rewards.filter((x: any) => x.data.walk).length || 0;
  return (
    <Modal title="Driver profile" close={close}>
      <h4 className="green">
        <Leaf /> {total} Green points
      </h4>
      <p>
        Modelled CO₂ reduction ·{" "}
        {(
          (((profile.data?.rewards.filter((x: any) => x.data.avoid).length ||
            0) *
            5) /
            60) *
          0.7 *
          2.31
        ).toFixed(2)}{" "}
        kg, assuming 5 fewer minutes of cruising per demo check-in reporting
        zero route exposure, 0.7 L/h and 2.31 kg/L.
      </p>
      <p>
        {total ? "Peripheral parker" : "Check in to earn points"}{" "}
        {walks > 0 ? " · City walker" : ""} · {walks} walks completed
      </p>
      {p.mode !== "live" && (
        <p>
          {total >= 15
            ? "Demo café coupon unlocked · GREEN15"
            : "Earn 15 points for a demo café coupon"}{" "}
          · No cash value
        </p>
      )}
      <label>
        Vehicle nickname
        <input
          placeholder="My vehicle"
          value={p.plate}
          onChange={(e) => p.set({ plate: e.target.value })}
        />
      </label>
      <h4>Saved destinations</h4>
      {!p.saved.length && <p>Bookmark a destination to save it here.</p>}
      {p.saved.map((x) => (
        <div className="between" key={x.name}>
          <button
            onClick={() => {
              p.set({ dest: x });
              close();
            }}
          >
            {x.name}
          </button>
          <button
            title="Remove"
            onClick={() => p.set({ saved: p.saved.filter((y) => y !== x) })}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <details>
        <summary>Preferences & language</summary>
        <Preferences />
      </details>
      <details>
        <summary>Parking history</summary>
        {!profile.data?.history.length && <p>No trips yet</p>}
        {profile.data?.history.map((x: any) => (
          <p key={x.id}>
            {x.data.name} · {x.status}
            <br />
            {india(x.created)} · {x.code}
          </p>
        ))}
      </details>
      {p.mode !== "live" ? (
        <button
          className="soft w-full mt-3"
          onClick={async () => {
            if (!confirm) return set(true);
            try {
              await api("demo/reset", {});
              p.set({ ...defaults, mode: p.mode });
              localStorage.setItem("parkflow-demo-reset", String(Date.now()));
              delete sessionStorage.trip;
              location.assign("/");
            } catch (e) {
              fail(e as Error);
            }
          }}
        >
          <RotateCcw />
          {confirm ? "Confirm reset of shared demo data" : "Reset Demo"}
        </button>
      ) : (
        <button
          className="soft"
          onClick={() => {
            delete sessionStorage.pfToken;
            delete sessionStorage.role;
            delete sessionStorage.trip;
            location.reload();
          }}
        >
          Sign out
        </button>
      )}
    </Modal>
  );
}
export function Login({ demo }: { demo: boolean }) {
  const [email, set] = useState(""),
    [pw, pass] = useState("");
  async function submit(mode: string) {
    try {
      const r = await api("auth/" + mode, { email, password: pw });
      sessionStorage.pfToken = r.token;
      sessionStorage.role = r.role;
      location.reload();
    } catch (e) {
      fail(e as Error);
    }
  }
  return (
    <div className="center">
      <img width="48" src="/icon.svg" />
      <h2>ParkZen AI · Live</h2>
      <p>
        Live listings require operator verification. Demo data stays separate.
      </p>
      <input
        placeholder="Email"
        type="email"
        value={email}
        onChange={(e) => set(e.target.value)}
      />
      <input
        placeholder="Password · 10+ characters"
        type="password"
        value={pw}
        onChange={(e) => pass(e.target.value)}
      />
      <button className="primary" onClick={() => submit("login")}>
        Sign in
      </button>
      <button className="soft" onClick={() => submit("register")}>
        Register driver
      </button>
      {demo && (
        <button onClick={() => usePrefs.getState().set({ mode: "demo" })}>
          Return to demo
        </button>
      )}
    </div>
  );
}
