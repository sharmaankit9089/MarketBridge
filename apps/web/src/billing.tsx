import { useEffect, useState } from "react";
import { z } from "zod";
import { billingRequest } from "./auth.js";
const plan = z.object({
  _id: z.string(),
  version: z.number(),
  name: z.string(),
  description: z.string(),
  priceInPaise: z.number(),
  status: z.string(),
  features: z.array(z.string()),
  campaignEntitlements: z.boolean(),
  customerLimit: z.number(),
  staffLimit: z.number(),
});
const sub = z.object({
  _id: z.string(),
  providerId: z.string().optional(),
  planId: z.string(),
  status: z.string(),
  open: z.boolean(),
  pendingPlan: z.string().optional(),
  cancelAtEnd: z.boolean().optional(),
  periodStart: z.string().optional(),
  periodEnd: z.string().optional(),
  nextCharge: z.string().optional(),
  accessUntil: z.string(),
  syncError: z.boolean().optional(),
});
const data = z.object({
  mode: z.string(),
  live: z.boolean().optional(),
  plans: z.array(plan),
  key: z.string().optional(),
  override: z.string().optional(),
  subscription: sub.nullish(),
  pending: z.number(),
  history: z.array(
    z.object({
      id: z.string(),
      status: z.string(),
      amount: z.number(),
      amount_refunded: z.number(),
      created_at: z.number(),
      invoice_id: z.string().nullable(),
      shopId: z.string(),
      planId: z.string(),
    }),
  ),
  shops: z.array(z.object({ _id: z.string(), name: z.string() })).optional(),
  stats: z.record(z.string(), z.number()).optional(),
  distribution: z
    .array(z.object({ plan: z.string(), active: z.number() }))
    .optional(),
  totals: z
    .array(
      z.object({
        _id: z.object({ month: z.string(), plan: z.string() }),
        collected: z.number(),
      }),
    )
    .optional(),
});
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n / 100,
  );
const date = (s?: string) =>
  s && new Date(s).getTime() > 0
    ? new Date(s).toLocaleDateString("en-IN")
    : "—";
type Response = { razorpay_payment_id: string; razorpay_signature: string };
type Checkout = new (options: {
  key: string;
  subscription_id: string;
  name: string;
  handler: (r: Response) => void;
}) => { open: () => void };
async function checkout(
  key: string,
  subscription_id: string,
  handler: (r: Response) => void,
) {
  const win = window as Window & { Razorpay?: Checkout };
  if (!win.Razorpay)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Checkout unavailable"));
      document.head.appendChild(script);
    });
  if (!win.Razorpay) throw new Error("Checkout unavailable");
  new win.Razorpay({
    key,
    subscription_id,
    name: "MarketBridge",
    handler,
  }).open();
}
export function Billing({ shopId, area }: { shopId?: string; area?: string }) {
  const [report, setReport] = useState<z.infer<typeof data>>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [refresh, reload] = useState(0),
    [page, setPage] = useState(1);
  useEffect(() => {
    let ignore = false;
    function read() {
      billingRequest(undefined, shopId, page)
        .then((v) => {
          if (!ignore) {
            setReport(data.parse(v));
            setError((current) =>
              current === "Unable to load billing" ? "" : current,
            );
          }
        })
        .catch(() => {
          if (!ignore) setError("Unable to load billing");
        });
    }
    read();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") read();
    }, 60000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [shopId, refresh, page]);
  const s = report?.subscription;
  async function pay(id: string, remote: string, key: string) {
    await checkout(
      key,
      remote,
      (r) =>
        void act("verify", {
          subscriptionId: id,
          paymentId: r.razorpay_payment_id,
          signature: r.razorpay_signature,
        }),
    );
  }
  async function act(action: string, fields: object = {}) {
    setError("");
    setBusy(true);
    try {
      const result = await billingRequest({
        action,
        shopId,
        ...(s && ["cancel", "change", "mock"].includes(action)
          ? { subscriptionId: s._id }
          : {}),
        ...fields,
      });
      if (action === "subscribe" && report?.mode === "razorpay") {
        const r = z
          .object({
            subscriptionId: z.string(),
            providerId: z.string(),
            key: z.string(),
          })
          .parse(result);
        await pay(r.subscriptionId, r.providerId, r.key);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update billing");
    } finally {
      setBusy(false);
      reload((n) => n + 1);
    }
  }
  const name = (id: string) => {
    const p = report?.plans.find((p) => p._id === id);
    return p ? p.name + " v" + p.version : id;
  };
  const current = report?.plans.find((p) => p._id === s?.planId);
  const plans = report?.plans.filter((p) => p.status === "active") ?? [];
  return (
    <section>
      <h2>{shopId ? "Monthly subscription" : "Subscription management"}</h2>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {!report && !error && <p role="status">Loading billing...</p>}
      {!report && error && (
        <button onClick={() => reload((n) => n + 1)}>Retry billing</button>
      )}
      {report && (
        <fieldset disabled={busy} className="min-w-0">
          <p>
            {report.mode === "mock"
              ? "Simulation · No real charges"
              : report.live
                ? "Razorpay live payments"
                : "Razorpay test mode"}{" "}
            · {report.pending} events pending
          </p>
          {report.stats && (
            <div className="my-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.entries(report.stats).map(([k, v]) => (
                <div className="rounded-lg bg-teal-50 p-3" key={k}>
                  {k === "mrr"
                    ? "Monthly recurring revenue"
                    : k === "collected"
                      ? "Collected revenue"
                      : k === "syncErrors"
                        ? "Reconciliation errors"
                        : k}
                  <strong className="block">
                    {["mrr", "collected"].includes(k) ? money(v) : v}
                  </strong>
                </div>
              ))}
            </div>
          )}
          {report.distribution && (
            <details>
              <summary>Plan distribution and monthly collections</summary>
              {report.distribution.map((d) => (
                <p key={d.plan}>
                  {name(d.plan)} · {d.active} active
                </p>
              ))}
              {report.totals?.map((t) => (
                <p key={t._id.month + t._id.plan}>
                  {t._id.month} · {name(t._id.plan)} · {money(t.collected)}
                </p>
              ))}
            </details>
          )}
          {!shopId && area === "plans" && (
            <>
              <details>
                <summary>Create a monthly plan</summary>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void act("plan", {
                      plan: {
                        name: f.get("name"),
                        description: f.get("description"),
                        priceInPaise: Number(f.get("price")),
                        customerLimit: Number(f.get("customers")),
                        staffLimit: Number(f.get("staff")),
                        features: f.getAll("feature"),
                        campaignEntitlements: f.has("campaigns"),
                      },
                    });
                  }}
                >
                  <p>
                    Reusing a name publishes a new version. Existing subscribers
                    keep their price.
                  </p>
                  <label>
                    Plan name
                    <input name="name" required />
                  </label>
                  <label>
                    Plan description
                    <input name="description" required />
                  </label>
                  <label>
                    Monthly fee in paise
                    <input
                      name="price"
                      type="number"
                      min="100"
                      defaultValue="29900"
                      required
                    />
                  </label>
                  <label>
                    Audience limit
                    <input
                      name="customers"
                      type="number"
                      min="1"
                      max="10000"
                      defaultValue="1000"
                      required
                    />
                  </label>
                  <label>
                    Staff limit
                    <input
                      name="staff"
                      type="number"
                      min="0"
                      defaultValue="2"
                      required
                    />
                  </label>
                  {["customers", "templates", "analytics"].map((x) => (
                    <label key={x}>
                      <input
                        type="checkbox"
                        name="feature"
                        value={x}
                        defaultChecked
                      />{" "}
                      {x}
                    </label>
                  ))}
                  <label>
                    <input name="campaigns" type="checkbox" defaultChecked />{" "}
                    Campaigns
                  </label>
                  <button>Publish plan</button>
                </form>
              </details>
              {plans.length > 0 && (
                <details>
                  <summary>Temporary access override</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void act("override", {
                        shopId: f.get("shop"),
                        planId: f.get("plan"),
                        reason: f.get("reason"),
                        days: Number(f.get("days")),
                      });
                    }}
                  >
                    <label>
                      Business
                      <select name="shop" required>
                        {report.shops?.map((x) => (
                          <option key={x._id} value={x._id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Access plan
                      <select name="plan">
                        {plans.map((p) => (
                          <option key={p._id} value={p._id}>
                            {name(p._id)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Days
                      <input
                        type="number"
                        name="days"
                        required
                        min="1"
                        max="30"
                      />
                    </label>
                    <label>
                      Audit reason
                      <input name="reason" minLength={5} required />
                    </label>
                    <button>Grant temporary access</button>
                  </form>
                </details>
              )}
            </>
          )}
          {report.override && (
            <p>Temporary access through {date(report.override)}</p>
          )}
          {s && (
            <div className="my-3 rounded-lg bg-slate-50 p-4">
              <strong>
                {name(s.planId)} · {s.status}
              </strong>
              <p>
                {current && money(current.priceInPaise)} / month ·{" "}
                {s.providerId}
              </p>
              <p>
                Period {date(s.periodStart)} – {date(s.periodEnd)} · Access
                until {date(s.accessUntil)}
              </p>
              <p>
                {!s.open || s.status === "completed"
                  ? "No further charges scheduled"
                  : s.cancelAtEnd
                    ? "Cancellation at period end"
                    : s.pendingPlan
                      ? "Switch to " + name(s.pendingPlan) + " at period end"
                      : "Next charge " + date(s.nextCharge)}
              </p>
              {["pending", "halted"].includes(s.status) && (
                <p role="alert">
                  Payment failed. Check your payment method before access
                  expires.
                </p>
              )}
              {s.status === "rejected" && (
                <p role="alert">
                  Subscription request declined. Check the plan and try again.
                </p>
              )}
              {s.syncError && (
                <p>Reconciliation required. Contact support before retrying.</p>
              )}
              {s.open && s.providerId && (
                <>
                  {report.mode === "mock" && s.status === "created" && (
                    <button
                      onClick={() => void act("mock", { event: "activate" })}
                    >
                      Authorize mock payment
                    </button>
                  )}
                  {report.key && s.status === "created" && (
                    <button
                      onClick={() =>
                        void pay(s._id, s.providerId!, report.key!).catch(() =>
                          setError("Checkout unavailable"),
                        )
                      }
                    >
                      Open Checkout
                    </button>
                  )}
                  {report.mode === "mock" &&
                    ["active", "pending", "halted"].includes(s.status) && (
                      <>
                        <button
                          onClick={() => void act("mock", { event: "renew" })}
                        >
                          Simulate renewal
                        </button>
                        <button
                          onClick={() => void act("mock", { event: "fail" })}
                        >
                          Simulate failed payment
                        </button>
                        <button
                          onClick={() => void act("mock", { event: "expire" })}
                        >
                          Simulate expiry
                        </button>
                      </>
                    )}
                  {s.status !== "completed" && !s.cancelAtEnd && (
                    <button
                      className="danger"
                      onClick={() => {
                        if (
                          window.confirm("Confirm subscription cancellation?")
                        )
                          void act("cancel");
                      }}
                    >
                      {s.status === "active"
                        ? "Cancel at period end"
                        : "Cancel subscription now"}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {area !== "payments" && area !== "overview" && (
            <>
              {!plans.length && (
                <p>
                  No active plans. A platform administrator can publish a
                  monthly plan.
                </p>
              )}
              <div className="my-3 grid gap-3 sm:grid-cols-3">
                {plans.map((p) => (
                  <div
                    key={p._id}
                    className="rounded-xl border border-slate-200 p-4"
                  >
                    <strong>
                      {name(p._id)} · {money(p.priceInPaise)}/mo
                    </strong>
                    <p>{p.description}</p>
                    <p>
                      {p.features.join(", ")} ·{" "}
                      {p.campaignEntitlements
                        ? p.customerLimit + " campaign recipients"
                        : "Campaigns excluded"}{" "}
                      · {p.staffLimit} staff
                    </p>
                    {!shopId ? (
                      <button
                        onClick={() => void act("archive", { planId: p._id })}
                      >
                        Archive {p.name}
                      </button>
                    ) : !s?.open ? (
                      <button
                        onClick={() => void act("subscribe", { planId: p._id })}
                      >
                        Choose {p.name}
                      </button>
                    ) : s.status === "active" &&
                      !s.pendingPlan &&
                      !s.cancelAtEnd &&
                      current &&
                      p._id !== current._id ? (
                      <button
                        onClick={() => void act("change", { planId: p._id })}
                      >
                        {p.priceInPaise > current.priceInPaise
                          ? "Upgrade"
                          : "Switch"}{" "}
                        next cycle
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          )}
          {(!area || area === "payments") && (
            <>
              <h3 className="font-semibold">Payment history</h3>
              {report.history.length === 0 && <p>No payments for this page.</p>}
              {report.history.map((p) => (
                <p
                  key={p.id}
                  className="break-all border-b border-slate-200 py-2 text-sm"
                >
                  {report.shops?.find((x) => x._id === p.shopId)?.name}{" "}
                  {new Date(p.created_at * 1000).toLocaleDateString("en-IN")} ·{" "}
                  {name(p.planId)} · {p.status} ·{" "}
                  {money(p.amount - p.amount_refunded)} · {p.invoice_id ?? p.id}
                </p>
              ))}
              <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                Newer payments
              </button>
              <button
                disabled={report.history.length < 25}
                onClick={() => setPage(page + 1)}
              >
                Older payments
              </button>
            </>
          )}
          <button onClick={() => reload((n) => n + 1)}>Refresh billing</button>
        </fieldset>
      )}
    </section>
  );
}
