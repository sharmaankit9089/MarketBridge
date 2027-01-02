import { useState, useEffect } from "react";
import { z } from "zod";
import {
  Activity,
  BarChart3,
  Building2,
  ClipboardList,
  CreditCard,
  FileText,
  Headphones,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  Settings,
  UsersRound,
  QrCode,
  Wallet,
  UserCog,
  Bell,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { overviewRequest } from "./auth.js";
const shared = z.object({
  modes: z.record(z.string(), z.string()),
  metrics: z.record(z.string(), z.number()),
});
const owner = shared.extend({
  days: z.array(z.object({ date: z.string(), count: z.number() })),
  events: z.array(
    z.object({ _id: z.string(), action: z.string(), createdAt: z.string() }),
  ),
  recent: z.array(
    z.object({
      _id: z.string(),
      name: z.string(),
      status: z.string(),
      eligible: z.number(),
      runAt: z.string(),
    }),
  ),
  connection: z.string(),
  subscription: z.string(),
});
const admin = shared.extend({
  settings: z.record(z.string(), z.string()),
  rows: z.array(
    z.object({
      id: z.string(),
      business: z.string(),
      status: z.string(),
      at: z.string(),
      summary: z.string(),
    }),
  ),
});
const schema = z.union([owner, admin]);
export const shopsMenu = [
  ["overview", "Overview", LayoutDashboard],
  ["customers", "Customers", UsersRound],
  ["qr", "QR Codes", QrCode],
  ["whatsapp", "WhatsApp Integration", MessageCircle],
  ["templates", "WhatsApp Templates", FileText],
  ["campaigns", "Broadcast Campaigns", Megaphone],
  ["analytics", "Analytics", BarChart3],
  ["billing", "Subscription and Billing", Wallet],
  ["team", "Team", UserCog],
  ["notifications", "Notifications", Bell],
  ["settings", "Settings", Settings],
  ["help", "Help and Support", Headphones],
] as const;
export const adminMenu = [
  ["overview", "Overview", LayoutDashboard],
  ["businesses", "Businesses", Building2],
  ["plans", "Subscription Plans", FileText],
  ["subscriptions", "Subscriptions", Wallet],
  ["payments", "Payments", CreditCard],
  ["campaigns", "Campaign Monitoring", Megaphone],
  ["integrations", "Integration Health", Activity],
  ["support", "Support Tickets", Headphones],
  ["audit", "Audit Logs", ClipboardList],
  ["settings", "Platform Settings", ShieldCheck],
] as const;
const stamp = (s: string) =>
  new Date(s).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
function Growth({ days }: { days: z.infer<typeof owner>["days"] }) {
  const peak = Math.max(...days.map((d) => d.count), 1);
  const [index, select] = useState(days.length - 1);
  return (
    <section className="growth">
      <h2>Customer growth</h2>
      <p>New customers per day · 30 days · UTC</p>
      <strong aria-live="polite">
        {days[index]?.date} · {days[index]?.count} new
      </strong>
      <div className="chart">
        {days.map((d, i) => (
          <button
            type="button"
            key={d.date}
            aria-label={d.date + ", " + d.count + " new customers"}
            aria-pressed={index === i}
            onFocus={() => select(i)}
            onPointerEnter={() => select(i)}
            onClick={() => select(i)}
          >
            <span
              style={{ height: Math.max(2, (100 * d.count) / peak) + "%" }}
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs">
        <span>{days[0]?.date}</span>
        <span>{days.at(-1)?.date}</span>
      </div>
    </section>
  );
}
export function Overview({ shopId, tab }: { shopId?: string; tab: string }) {
  const [state, set] = useState<z.infer<typeof schema>>(),
    [error, fail] = useState(false),
    [tick, reload] = useState(0),
    [page, turn] = useState(1);
  useEffect(() => {
    let ignore = false;
    const query = shopId
      ? "shopId=" + shopId
      : "tab=" + (tab === "settings" ? "overview" : tab) + "&page=" + page;
    function load() {
      overviewRequest(query)
        .then((r) => {
          if (!ignore) {
            set(schema.parse(r));
            fail(false);
          }
        })
        .catch(() => {
          if (!ignore) fail(true);
        });
    }
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [shopId, tab, tick, page]);
  if (error)
    return (
      <section role="alert">
        Could not load overview.{" "}
        <button onClick={() => reload(tick + 1)}>Try again</button>
      </section>
    );
  if (!state) return <section role="status">Loading activity…</section>;
  return (
    <>
      <div className="modebar">
        <span>
          {Object.entries(state.modes)
            .map(([k, v]) => k + " · " + v)
            .join("   /   ")}
        </span>
        <button aria-label="Refresh overview" onClick={() => reload(tick + 1)}>
          <RefreshCw size={16} />
        </button>
      </div>
      {["overview", "analytics", "integrations"].includes(tab) && (
        <div className="numbers">
          {Object.entries(state.metrics).map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value.toLocaleString("en-IN")}</strong>
            </div>
          ))}
        </div>
      )}
      {"days" in state ? (
        <>
          <div className="insights">
            <Growth days={state.days} />
            <section>
              <h2>Shop status</h2>
              <p>
                Subscription <strong>{state.subscription}</strong>
              </p>
              <p>
                WhatsApp <strong>{state.connection}</strong>
              </p>
              <h3>Recent activity</h3>
              {!state.events.length && <p>No recent activity</p>}
              {state.events.slice(0, 4).map((e) => (
                <p key={e._id}>
                  {e.action.replaceAll(".", " ")}{" "}
                  <small>{stamp(e.createdAt)}</small>
                </p>
              ))}
            </section>
          </div>
          <section>
            <h2>Recent campaigns</h2>
            {!state.recent.length && (
              <p>
                No campaigns yet. Choose Broadcast Campaigns to get started.
              </p>
            )}
            {state.recent.map((c) => (
              <div className="datarow" key={c._id}>
                <b>{c.name}</b>
                <span>{c.status}</span>
                <span>{c.eligible} eligible</span>
                <span>{stamp(c.runAt)}</span>
              </div>
            ))}
          </section>
        </>
      ) : tab === "settings" ? (
        <section>
          <h2>Current platform configuration</h2>
          <p>Read-only · Managed through server configuration.</p>
          {Object.entries(state.settings).map(([k, v]) => (
            <div className="datarow" key={k}>
              <b>{k}</b>
              <span>{v}</span>
            </div>
          ))}
        </section>
      ) : (
        tab !== "overview" && (
          <section>
            {!state.rows.length && <p>No records on this page.</p>}
            {state.rows.map((r) => (
              <div className="datarow" key={r.id}>
                <b>{r.business}</b>
                <span>{r.summary}</span>
                <span>{r.status}</span>
                <span>{stamp(r.at)}</span>
              </div>
            ))}
            <button disabled={page === 1} onClick={() => turn(page - 1)}>
              Previous
            </button>
            <button
              disabled={state.rows.length < 25}
              onClick={() => turn(page + 1)}
            >
              Next
            </button>
          </section>
        )
      )}
    </>
  );
}
