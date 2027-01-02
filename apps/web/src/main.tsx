import { lazy, Suspense } from "react";
import { PublicSite } from "./public.js";
const Shops = lazy(() =>
  import("./shops.js").then((m) => ({ default: m.Shops })),
);
import { HashRouter, Link, Route, Routes } from "react-router";
import { authPages, AuthPage } from "./auth.js";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { Activity, RefreshCw, Waypoints } from "lucide-react";
import { z } from "zod";
import { healthSchema } from "@mb/shared";
import "./styles.css";

const base = z
  .url({ protocol: /^https?$/ })
  .parse(import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5000/api/v1");
const name = import.meta.env.VITE_APP_NAME || "MarketBridge";

function Status() {
  const [state, setState] = useState("Checking services");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch(base + "/health/ready", {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(6000),
          ]),
        });
        if (
          !response.ok ||
          healthSchema.parse(await response.json()).data.status !== "ready"
        )
          throw new Error();
        setState("Services ready");
      } catch {
        if (!controller.signal.aborted) setState("Services unavailable");
      }
    }
    void check();
    return () => controller.abort();
  }, [attempt]);
  const pending = state === "Checking services";
  return (
    <main className="mx-auto max-w-2xl px-6 pt-[15vh]">
      <header className="flex items-center gap-3 text-xl font-bold tracking-tight">
        <Waypoints className="text-teal-700" size={32} />
        {name}
        <Link to="/login" className="ml-auto text-base text-teal-800">
          Sign in
        </Link>
      </header>
      <h1 className="mt-14 mb-6 text-4xl font-semibold tracking-tight">
        Service status
      </h1>
      <section className="rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div
          role="status"
          className="flex items-center gap-3 text-xl font-semibold"
        >
          <Activity
            className={
              state === "Services unavailable"
                ? "text-rose-600"
                : "text-teal-700"
            }
          />
          {state}
        </div>
        <p className="mt-3 mb-7 text-slate-600">
          This check covers the API, MongoDB and Redis.
        </p>
        <button
          disabled={pending}
          onClick={() => {
            setState("Checking services");
            setAttempt((a) => a + 1);
          }}
          className="flex items-center gap-2 rounded-lg bg-teal-800 px-4 py-2.5 font-medium text-white hover:bg-teal-900 disabled:opacity-60"
        >
          <RefreshCw size={16} />
          Check again
        </button>
      </section>
    </main>
  );
}
document.documentElement.dataset.theme =
  localStorage.getItem("mb-theme") === "dark" ? "dark" : "light";
createRoot(document.getElementById("root")!).render(
  <HashRouter>
    <Suspense
      fallback={
        <p role="status" className="p-10">
          Loading workspace…
        </p>
      }
    >
      <Routes>
        <Route path="/shops" element={<Shops />} />
        <Route path="/admin" element={<Shops platformOnly key="admin" />} />
        <Route path="/status" element={<Status />} />
        {[
          "home",
          "features",
          "pricing",
          "about",
          "contact",
          "terms",
          "privacy",
        ].map((page) => (
          <Route
            key={page}
            path={page === "home" ? "/" : "/" + page}
            element={<PublicSite key={page} page={page} />}
          />
        ))}
        <Route
          path="*"
          element={
            <main className="wrap content">
              <h1>Page not found</h1>
              <Link to="/">Return home</Link>
            </main>
          }
        />
        {authPages.map((page) => (
          <Route
            path={page}
            key={page}
            element={<AuthPage key={page} page={page} />}
          />
        ))}
      </Routes>
    </Suspense>
  </HashRouter>,
);
