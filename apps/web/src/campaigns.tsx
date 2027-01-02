import { useEffect, useState } from "react";
import { z } from "zod";
import { preview } from "@mb/shared";
import { campaignRequest as request, shopRequest } from "./auth.js";
const campaign = z.object({
  _id: z.string(),
  name: z.string(),
  status: z.string(),
  eligible: z.number(),
  runAt: z.string(),
  estimate: z.number().nullable(),
  price: z.object({ currency: z.string() }),
});
const template = z.object({
  _id: z.string(),
  name: z.string(),
  language: z.string(),
  body: z.string(),
  examples: z.array(z.string()),
  eligible: z.boolean(),
  header: z.string(),
  footer: z.string(),
  buttons: z.array(z.string()),
});
const contact = z.object({
  _id: z.string(),
  name: z.string(),
  whatsappUserId: z.string(),
});
const estimate = z.object({
  eligible: z.number(),
  selected: z.number(),
  estimate: z.number().nullable(),
  price: z.object({ currency: z.string() }),
  samples: z.array(z.string()),
});
const stats = z.object({
  status: z.string(),
  selected: z.number(),
  eligible: z.number(),
  queued: z.number(),
  processing: z.number(),
  accepted: z.number(),
  sent: z.number(),
  delivered: z.number(),
  read: z.number(),
  failed: z.number(),
  skipped: z.number(),
  unknown: z.number(),
  cancelled: z.number(),
  progress: z.number(),
  deliveryRate: z.number(),
  readRate: z.number(),
});
const progress = ["PROCESSING", "QUEUED", "SCHEDULED"];
export function Campaigns({ shop }: { shop: string }) {
  const [config, setConfig] = useState<{
    live: boolean;
    enabled: boolean;
    shop: string;
  }>();
  useEffect(() => {
    let ignore = false;
    request(shop, "/config")
      .then((v) => {
        if (!ignore)
          setConfig({
            ...z.object({ live: z.boolean(), enabled: z.boolean() }).parse(v),
            shop,
          });
      })
      .catch(() => {
        if (!ignore) setError("Delivery settings unavailable.");
      });
    return () => {
      ignore = true;
    };
  }, [shop]);
  const [list, setList] = useState<z.infer<typeof campaign>[]>([]),
    [templates, setTemplates] = useState<z.infer<typeof template>[]>([]),
    [people, setPeople] = useState<z.infer<typeof contact>[]>([]);
  const [step, setStep] = useState(0),
    [name, setName] = useState(""),
    [id, setId] = useState(""),
    [values, setValues] = useState<string[]>([]),
    [media, setMedia] = useState(""),
    [tag, setTag] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [manual, setManual] = useState(false),
    [when, setWhen] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [key, newKey] = useState<string>(crypto.randomUUID()),
    [detail, open] = useState(""),
    [report, setReport] = useState<z.infer<typeof stats>>(),
    [quote, setQuote] = useState<z.infer<typeof estimate>>(),
    [revision, reload] = useState(0);
  const row = z.object({
    customerId: z.string(),
    status: z.string(),
    reason: z.string().optional(),
  });
  const [recipients, setRecipients] = useState<z.infer<typeof row>[]>([]),
    [history, setHistory] = useState(1),
    [part, setPart] = useState(1);
  const active = templates.find((t) => t._id === id);
  const input = {
    name,
    templateId: id,
    values,
    ...(media ? { mediaId: media } : {}),
    audience: {
      consentStatus: "subscribed",
      ...(manual ? { ids } : {}),
      ...(tag ? { tag } : {}),
    },
  };
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let ignore = false;
    async function update() {
      try {
        const rows = z
          .array(campaign)
          .parse(await request(shop, "", undefined, undefined, history));
        if (ignore) return;
        setList(rows);
        if (detail) {
          const data = stats.parse(
            await request(shop, "/" + detail + "/analytics"),
          );
          const snapshot = z
            .array(row)
            .parse(
              await request(
                shop,
                "/" + detail + "/recipients",
                undefined,
                undefined,
                part,
              ),
            );
          if (!ignore) {
            setReport(data);
            setRecipients(snapshot);
          }
        }
      } catch {
        if (!ignore) setError("Could not refresh campaigns.");
      }
    }
    void update();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void update();
    }, 30000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [shop, detail, revision, history, part]);
  useEffect(() => {
    if (!manual || step !== 3) return;
    let ignore = false;
    const timer = setTimeout(() => {
      shopRequest(
        "/" +
          shop +
          "/customers?consentStatus=subscribed&page=" +
          page +
          "&q=" +
          encodeURIComponent(search) +
          (tag ? "&tag=" + encodeURIComponent(tag) : ""),
      )
        .then((v) => {
          if (!ignore)
            setPeople(z.object({ rows: z.array(contact) }).parse(v).rows);
        })
        .catch(() => setError("Unable to load customers."));
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [shop, step, manual, search, page, tag]);
  async function next() {
    if (step === 1) {
      const data = z
        .object({ rows: z.array(template) })
        .parse(await shopRequest("/" + shop + "/templates"));
      setTemplates(data.rows.filter((t) => t.eligible));
    }
    if (step === 3)
      setQuote(estimate.parse(await request(shop, "/estimate", input)));
    setStep(step + 1);
  }
  async function send(draft: boolean, existing?: string) {
    if (!draft && (!config?.enabled || config.shop !== shop))
      throw new Error("Delivery unavailable");
    const live = !draft && config?.live;
    if (
      live &&
      !window.confirm(
        "Launch a real WhatsApp campaign? Messaging charges may apply.",
      )
    )
      return;
    const confirmation = live ? { confirmLive: true } : {};
    const result = z.object({ campaignId: z.string() }).parse(
      await request(
        shop,
        existing ? "/" + existing + "/launch" : "",
        existing
          ? confirmation
          : {
              ...confirmation,
              ...input,
              draft,
              ...(!draft && when
                ? { scheduleAt: new Date(when).toISOString() }
                : {}),
            },
        existing ?? key,
      ),
    );
    setHistory(1);
    setPart(1);
    open(result.campaignId);
    setReport(undefined);
    reload((v) => v + 1);
    setStep(0);
    setName("");
    setWhen("");
    setId("");
    setValues([]);
    setMedia("");
    setTag("");
    setIds([]);
    setManual(false);
    newKey(crypto.randomUUID());
  }
  return (
    <section>
      <h2>WhatsApp campaigns</h2>
      <p className="text-sm">
        {!config
          ? "Checking delivery"
          : !config.enabled
            ? "Delivery disabled"
            : config.live
              ? "Live WhatsApp delivery"
              : "Mock delivery only"}{" "}
        · Charges shown are estimates, separate from your subscription.
      </p>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {!step ? (
        <button
          onClick={() => {
            newKey(crypto.randomUUID());
            setStep(1);
          }}
        >
          New campaign
        </button>
      ) : (
        <div className="mt-4 rounded-xl bg-slate-50 p-4">
          <h3 className="mb-3 font-semibold">
            Step {step} of 6 ·{" "}
            {
              [
                "Campaign information",
                "Approved template",
                "Subscribed audience",
                "Personalised preview",
                "Review estimate",
                "Send or schedule",
              ][step - 1]
            }
          </h3>
          {step === 1 && (
            <label>
              Campaign name
              <input
                value={name}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {step === 2 && (
            <>
              <label>
                Approved template
                <select
                  value={id}
                  onChange={(e) => {
                    const t = templates.find((t) => t._id === e.target.value);
                    setId(e.target.value);
                    setValues(
                      t?.examples.map((v, i) => (i ? v : "{name}")) ?? [],
                    );
                    setMedia("");
                  }}
                >
                  <option value="">Choose a template</option>
                  {templates.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name} · {t.language}
                    </option>
                  ))}
                </select>
              </label>
              {!templates.length && (
                <p>Sync approved marketing templates first.</p>
              )}
              {values.map((v, i) => (
                <label key={i}>
                  Variable {i + 1} · use {"{name}"} for customer name
                  <input
                    value={v}
                    onChange={(e) =>
                      setValues(
                        values.map((s, j) => (j === i ? e.target.value : s)),
                      )
                    }
                  />
                </label>
              ))}
              {active && active.header !== "NONE" && (
                <label>
                  {active.header} media ID
                  <input
                    value={media}
                    onChange={(e) => setMedia(e.target.value)}
                  />
                </label>
              )}
              {active && <p>{preview(active.body, values)}</p>}
            </>
          )}
          {step === 3 && (
            <>
              <label>
                Audience tag (optional)
                <input
                  value={tag}
                  onChange={(e) => {
                    setTag(e.target.value);
                    setPage(1);
                    setIds([]);
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={manual}
                  onChange={(e) => setManual(e.target.checked)}
                />{" "}
                Select individual customers
              </label>
              {manual && (
                <>
                  <label>
                    Find subscribers
                    <input
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                    />
                  </label>
                  {people.map((p) => (
                    <label key={p._id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(p._id)}
                        onChange={(e) =>
                          setIds(
                            e.target.checked
                              ? [...ids, p._id]
                              : ids.filter((x) => x !== p._id),
                          )
                        }
                      />{" "}
                      {p.name} · {p.whatsappUserId}
                    </label>
                  ))}
                  <button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous subscribers
                  </button>
                  <button
                    disabled={people.length < 20}
                    onClick={() => setPage(page + 1)}
                  >
                    Next subscribers
                  </button>
                  {ids.length} selected
                </>
              )}
            </>
          )}
          {step === 4 && quote && (
            <>
              {quote.samples.map((s, i) => (
                <p className="my-2 rounded-lg bg-white p-3" key={i}>
                  {s} {active?.footer}
                </p>
              ))}
              {!quote.eligible && <p>No eligible subscribers</p>}
            </>
          )}
          {step >= 5 && quote && (
            <p>
              {quote.eligible} eligible of {quote.selected} selected · Estimated
              messaging cost{" "}
              {quote.estimate === null
                ? "unavailable"
                : quote.price.currency + " " + quote.estimate}
            </p>
          )}
          {step === 6 && (
            <>
              <label>
                Schedule in local time (optional)
                <input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </label>
              <button
                disabled={busy || !quote?.eligible}
                onClick={() => void action(() => send(false))}
              >
                {when
                  ? "Schedule campaign"
                  : config?.live
                    ? "Send live campaign"
                    : "Send mock campaign"}
              </button>
              <button
                disabled={busy}
                onClick={() => void action(() => send(true))}
              >
                Save campaign draft
              </button>
            </>
          )}
          <button disabled={busy} onClick={() => setStep(step - 1)}>
            {step === 1 ? "Close wizard" : "Back"}
          </button>
          {step < 6 && (
            <button
              disabled={
                busy ||
                !name.trim() ||
                (step === 2 && (!active || values.some((v) => !v.trim()))) ||
                (step === 3 && manual && !ids.length)
              }
              onClick={() => void action(next)}
            >
              Continue campaign
            </button>
          )}
        </div>
      )}
      <button onClick={() => reload((v) => v + 1)}>Refresh campaigns</button>
      {list.map((c) => (
        <article key={c._id} className="mt-4 border-t border-slate-200 pt-3">
          <strong>{c.name}</strong> · {c.status} · {c.eligible} eligible ·{" "}
          {new Date(c.runAt).toLocaleString()}
          <div>
            <button
              onClick={() => {
                setReport(undefined);
                setPart(1);
                open(detail === c._id ? "" : c._id);
              }}
            >
              {detail === c._id ? "Hide statistics" : "View statistics"}
            </button>
            {c.status === "DRAFT" && (
              <button
                disabled={busy}
                onClick={() => void action(() => send(false, c._id))}
              >
                {config?.live ? "Launch live draft" : "Launch mock draft"}
              </button>
            )}
            {[...progress, "DRAFT"].includes(c.status) && (
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await request(shop, "/" + c._id + "/cancel", {});
                    reload((v) => v + 1);
                  })
                }
              >
                Cancel unsent
              </button>
            )}
          </div>
          {detail === c._id && report && (
            <>
              <progress
                className="w-full"
                aria-label="Delivery progress"
                max="100"
                value={report.progress}
              />
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <p className="rounded-lg bg-teal-50 p-2 text-sm">
                  Estimated cost ·{" "}
                  {c.estimate === null
                    ? "Unavailable"
                    : c.price.currency + " " + c.estimate}
                </p>
                {Object.entries(report).map(([k, v]) => (
                  <p key={k} className="rounded-lg bg-teal-50 p-2 text-sm">
                    {k} · {v}
                    {/Rate|progress/.test(k) ? "%" : ""}
                  </p>
                ))}
              </div>
              <details>
                <summary>Recipient status</summary>
                {recipients.map((r) => (
                  <p key={r.customerId}>
                    {r.customerId} · {r.status} {r.reason}
                  </p>
                ))}
                <button disabled={part === 1} onClick={() => setPart(part - 1)}>
                  Previous recipients
                </button>
                <button
                  disabled={recipients.length < 50}
                  onClick={() => setPart(part + 1)}
                >
                  Next recipients
                </button>
              </details>
            </>
          )}
        </article>
      ))}
      <button disabled={history === 1} onClick={() => setHistory(history - 1)}>
        Newer campaigns
      </button>
      <button
        disabled={list.length < 25}
        onClick={() => setHistory(history + 1)}
      >
        Older campaigns
      </button>
    </section>
  );
}
