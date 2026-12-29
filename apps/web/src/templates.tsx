import { useEffect, useState } from "react";
import { z } from "zod";
import { preview, templateDraft } from "@mb/shared";
import { shopRequest } from "./auth.js";
import { MessagesSquare } from "lucide-react";
const template = z.object({
  _id: z.uuid(),
  name: z.string(),
  language: z.string(),
  status: z.string(),
  category: z.string(),
  body: z.string(),
  examples: z.array(z.string()),
  header: z.string(),
  footer: z.string(),
  buttons: z.array(z.string()),
  eligible: z.boolean(),
  selected: z.boolean(),
});
const catalog = z.object({ mode: z.string(), rows: z.array(template) });
type Content = Pick<
  z.infer<typeof template>,
  "header" | "body" | "examples" | "buttons" | "footer"
>;
function Message({ data }: { data: Content }) {
  return (
    <div className="rounded-xl bg-teal-50 p-4">
      <strong className="text-xs uppercase text-teal-900">
        Message preview
      </strong>
      <div className="mt-2 rounded-lg bg-white p-4 shadow-sm">
        {data.header !== "NONE" && (
          <div className="mb-2 rounded bg-slate-100 p-3 text-sm">
            {data.header} attachment
          </div>
        )}
        <p className="whitespace-pre-wrap">
          {preview(data.body, data.examples) ||
            "Enter message text to preview it here."}
        </p>
        <small>{data.footer}</small>
        {data.buttons.map((b, i) => (
          <p
            className="mt-2 border-t border-slate-200 pt-2 text-center text-teal-800"
            key={i}
          >
            {b}
          </p>
        ))}
      </div>
    </div>
  );
}
const split = (s: string) =>
  s
    .split("|")
    .map((v) => v.trim())
    .filter(Boolean);
export function Templates({ shopId }: { shopId: string }) {
  const path = "/" + shopId + "/templates";
  const [data, setData] = useState<z.infer<typeof catalog>>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, edit] = useState(false),
    [view, setView] = useState("");
  const [body, setBody] = useState(""),
    [values, setValues] = useState(""),
    [footer, setFooter] = useState(""),
    [buttons, setButtons] = useState(""),
    [header, setHeader] = useState("NONE");
  const content = {
    body,
    examples: split(values),
    footer,
    buttons: split(buttons),
    header,
  };
  useEffect(() => {
    let active = true;
    shopRequest(path)
      .then((v) => {
        if (active) setData(catalog.parse(v));
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  async function act(action: string, input: object = {}) {
    setError("");
    setBusy(true);
    try {
      const result = catalog.parse(
        await shopRequest(path + "/" + action, "POST", input),
      );
      setData(result);
      edit(false);
      if (action === "draft") {
        setView(result.rows[0]?._id ?? "");
        setBody("");
        setValues("");
        setHeader("NONE");
        setButtons("");
        setFooter("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }
  const active =
    data?.rows.find((t) => t._id === view) ??
    data?.rows.find((t) => t.selected) ??
    data?.rows.find((t) => t.eligible) ??
    data?.rows[0];
  return (
    <section>
      <h2 className="flex items-center gap-2">
        <MessagesSquare />
        WhatsApp templates
      </h2>
      <p>
        Sync the connected account to refresh approval status. Only supported,
        recently synced marketing templates can be selected.
      </p>
      {data?.mode === "mock" && (
        <p className="mt-2 text-sm text-teal-800">
          Mock catalog · Submissions stay pending. No messages are sent to Meta.
        </p>
      )}
      <button disabled={busy} onClick={() => void act("sync")}>
        Sync templates
      </button>
      <button
        disabled={busy}
        onClick={() => {
          edit(!editing);
          setError("");
        }}
      >
        {editing ? "Cancel draft" : "New template"}
      </button>
      {error && (
        <p className="my-2 text-red-800" role="alert">
          {error}
        </p>
      )}
      {editing ? (
        <div className="mt-5 grid items-start gap-4 md:grid-cols-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              const result = templateDraft.safeParse({
                ...content,
                name: fields.get("name"),
                language: fields.get("language"),
                mediaHandle: fields.get("mediaHandle") ?? "",
              });
              if (!result.success) {
                setError(result.error.issues[0]?.message ?? "Review template");
                return;
              }
              void act("draft", result.data);
            }}
          >
            <label>
              Template name
              <input
                name="name"
                placeholder="weekend_sale"
                pattern="[a-z][a-z0-9_]{0,127}"
                required
              />
            </label>
            <label>
              Template language
              <select name="language" defaultValue="en_US">
                {templateDraft.shape.language.options.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Media header
              <select
                value={header}
                onChange={(e) => setHeader(e.target.value)}
              >
                {templateDraft.shape.header.options.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            {header !== "NONE" && (
              <label>
                Meta upload handle
                <input required name="mediaHandle" maxLength={2048} />
              </label>
            )}
            <label>
              Message body
              <textarea
                required
                value={body}
                maxLength={1024}
                placeholder={"Hi {{1}}, discover our new offers."}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <label>
              Variable examples in order, separated by |
              <input
                value={values}
                placeholder="Asha | Friday"
                onChange={(e) => setValues(e.target.value)}
              />
            </label>
            <label>
              Footer
              <input
                maxLength={60}
                value={footer}
                onChange={(e) => setFooter(e.target.value)}
              />
            </label>
            <label>
              Quick replies, up to 3 separated by |
              <input
                value={buttons}
                onChange={(e) => setButtons(e.target.value)}
              />
            </label>
            <button disabled={busy}>Save draft</button>
          </form>
          <Message data={content} />
        </div>
      ) : (
        active && (
          <div className="mt-5 grid items-start gap-4 md:grid-cols-2">
            <div>
              <label>
                Template library
                <select
                  value={active._id}
                  onChange={(e) => setView(e.target.value)}
                >
                  {data?.rows.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name} · {t.language} · {t.status}
                      {t.selected ? " ✓" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p className="mt-3 font-semibold">
                {active.category} · {active.status}
              </p>
              {active.status === "DRAFT" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (
                      data?.mode === "mock" ||
                      confirm("Submit this draft to Meta for review?")
                    )
                      void act("submit", { id: active._id });
                  }}
                >
                  Submit for approval
                </button>
              )}
              {active.eligible && (
                <button
                  disabled={busy || active.selected}
                  onClick={() => void act("select", { id: active._id })}
                >
                  {active.selected
                    ? "Selected for marketing"
                    : "Select for marketing"}
                </button>
              )}
              {active.status === "APPROVED" && !active.eligible && (
                <p>
                  Unavailable for marketing. Check category, components and last
                  sync.
                </p>
              )}
            </div>
            <Message data={active} />
          </div>
        )
      )}
    </section>
  );
}
const history = z.object({
  reply: z.string().optional(),
  windowEnds: z.string().nullable(),
  events: z.array(
    z.object({
      at: z.string(),
      status: z.string(),
      wording: z.string(),
      source: z.string(),
      version: z.number(),
      prompt: z.string().optional(),
    }),
  ),
});
export function ConsentHistory({ path }: { path: string }) {
  const [data, setData] = useState<z.infer<typeof history>>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    shopRequest(path)
      .then((v) => {
        if (active) setData(history.parse(v));
      })
      .catch(() => {
        if (active) setError("Unable to load consent history.");
      });
    return () => {
      active = false;
    };
  }, [path]);
  return (
    <div className="my-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
      <h4 className="font-semibold">Marketing consent history</h4>
      {error}
      {data && (
        <>
          <p>
            Service reply window ·{" "}
            {data.windowEnds && Date.parse(data.windowEnds) > Date.now()
              ? "until " + new Date(data.windowEnds).toLocaleString()
              : "closed"}
          </p>
          {data.reply && <p>Consent reply · {data.reply}</p>}
          {!data.events.length && <p>No recorded decision</p>}
          {data.events.map((event, i) => (
            <div key={i} className="mt-3 border-t border-slate-200 pt-2">
              <strong>{event.status.replace("_", " ")}</strong> ·{" "}
              {new Date(event.at).toLocaleString()} · {event.source} · v
              {event.version}
              {event.prompt && <p>{event.prompt}</p>}
              <p>{event.wording}</p>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
