import { useState, useEffect } from "react";
import { z } from "zod";
import { QrCode, UsersRound } from "lucide-react";
import { ConsentHistory } from "./templates.js";
import { shopRequest } from "./auth.js";
import "./customers.css";
const qrSchema = z.object({
  png: z.string(),
  svg: z.string(),
  phone: z.string(),
  message: z.string(),
  scans: z.number(),
  url: z.string(),
});
const row = z.object({
  _id: z.uuid(),
  phone: z.string().nullable(),
  name: z.string(),
  whatsappUserId: z.string(),
  source: z.string(),
  consentStatus: z.string(),
  tags: z.array(z.string()),
  firstInteractionAt: z.string(),
  lastInteractionAt: z.string(),
  createdAt: z.string(),
  interactions: z.number(),
});
const pageSchema = z.object({
  rows: z.array(row),
  total: z.number(),
  page: z.number(),
});
function failure(e: unknown) {
  return e instanceof Error ? e.message : "Please retry";
}
const date = (s: string) =>
  new Date(s).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export function QrPanel({
  shopId,
  name,
  logo,
  onReady,
}: {
  shopId: string;
  name: string;
  logo: string;
  onReady: (ready: boolean) => void;
}) {
  const path = "/" + shopId + "/qr";
  const [qr, setQr] = useState<z.infer<typeof qrSchema> | null>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let ignore = false;
    shopRequest(path)
      .then((value) => {
        if (!ignore) {
          setQr(qrSchema.nullable().parse(value));
          onReady(!!value);
        }
      })
      .catch((e) => {
        if (!ignore) setError(failure(e));
      });
    return () => {
      ignore = true;
    };
  }, [path, onReady]);
  async function update(generate: boolean) {
    if (
      generate &&
      qr &&
      !confirm(
        "Replace this QR code? Previously printed copies will stop working.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      const result = qrSchema.parse(
        await shopRequest(
          path,
          generate ? "POST" : "GET",
          generate ? {} : undefined,
        ),
      );
      setQr(result);
      onReady(true);
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="qr-panel">
      <h2 className="flex items-center gap-2">
        <QrCode />
        WhatsApp QR code
      </h2>
      {error && <p role="alert">{error}</p>}
      {qr ? (
        <div className="grid gap-6 sm:grid-cols-[minmax(200px,1fr)_2fr]">
          <div className="standee">
            {logo && (
              <img
                src={logo}
                alt=""
                referrerPolicy="no-referrer"
                className="mx-auto mb-2 size-12 object-contain"
              />
            )}
            <h3>{name}</h3>
            <img src={qr.png} alt="WhatsApp QR preview" />
            <strong>Scan for offers &amp; updates</strong>
            <p>Send the prepared WhatsApp message to subscribe.</p>
            <p>+{qr.phone}</p>
          </div>
          <div>
            <strong className="text-2xl">{qr.scans} scan requests</strong>
            <p className="text-sm">
              Scans are anonymous and may include repeat visits.
            </p>
            <p className="my-4 rounded-xl bg-slate-50 p-4">{qr.message}</p>
            {new URL(qr.url).hostname === "localhost" && (
              <p className="text-sm text-amber-800">
                Local preview only. Set a public API URL before printing for
                customers.
              </p>
            )}
            <div className="flex flex-wrap gap-4 py-3 font-semibold text-teal-800">
              <a href={qr.png} download="whatsapp.png">
                Download PNG
              </a>
              <a href={qr.svg} download="whatsapp.svg">
                Download SVG
              </a>
            </div>
            <button onClick={() => window.print()}>
              Print standee / Save PDF
            </button>
            <button disabled={busy} onClick={() => void update(false)}>
              Refresh scans
            </button>
          </div>
        </div>
      ) : (
        <p>
          Let visitors subscribe by sending a message to your connected number.
        </p>
      )}
      <button
        disabled={busy || qr === undefined}
        onClick={() => void update(true)}
      >
        {qr ? "Regenerate QR code" : "Generate QR code"}
      </button>
    </section>
  );
}
export function CustomerPanel({
  shopId,
  owner,
}: {
  shopId: string;
  owner: boolean;
}) {
  const path = "/" + shopId + "/customers";
  const [page, setPage] = useState(1),
    [filters, setFilters] = useState(""),
    [revision, reload] = useState(0),
    [data, setData] = useState<z.infer<typeof pageSchema>>(),
    [error, setError] = useState(""),
    [selected, select] = useState(""),
    [busy, setBusy] = useState(false);
  const url = path + "?page=" + page + "&" + filters;
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !selected && !busy)
        reload((v) => v + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, [selected, busy]);
  useEffect(() => {
    let ignore = false;
    setError("");
    setData(undefined);
    shopRequest(url)
      .then((v) => {
        if (!ignore) {
          const result = pageSchema.parse(v);
          if (page > 1 && !result.rows.length) setPage(page - 1);
          else setData(result);
        }
      })
      .catch((e) => {
        if (!ignore) setError(failure(e));
      });
    return () => {
      ignore = true;
    };
  }, [url, revision, page]);
  const current = data?.rows.find((c) => c._id === selected);
  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }
  async function download(format: string) {
    const file = z
      .object({ content: z.string() })
      .parse(await shopRequest(url + "&format=" + format));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0))], {
        type:
          format === "csv"
            ? "text/csv"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    a.download = "customers." + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  return (
    <section className="crm min-w-0">
      <h2 className="flex gap-2 items-center">
        <UsersRound />
        Customers {data && "(" + data.total + ")"}
      </h2>
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          const params = new URLSearchParams();
          new FormData(e.currentTarget).forEach((v, k) => {
            if (String(v).trim()) params.set(k, String(v).trim());
          });
          setFilters(params.toString());
          setPage(1);
          select("");
          reload((v) => v + 1);
        }}
      >
        <label>
          Search
          <input name="q" placeholder="Name, phone or ID" maxLength={100} />
        </label>
        <label>
          Consent
          <select name="consentStatus">
            <option value="">Any status</option>
            <option value="subscribed">Subscribed</option>
            <option value="unknown">Unknown</option>
            <option value="opted_out">Opted out</option>
          </select>
        </label>
        <label>
          Source
          <select name="source">
            <option value="">All sources</option>
            <option value="qr">QR message</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        </label>
        <label>
          Tag
          <input name="tag" placeholder="Exact tag" maxLength={40} />
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button>Apply filters</button>
          <button
            type="reset"
            onClick={() => {
              setPage(1);
              setFilters("");
              select("");
              reload((v) => v + 1);
            }}
          >
            Reset
          </button>
          <button type="button" onClick={() => reload((v) => v + 1)}>
            Refresh customers
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {data &&
        (!data.total ? (
          <p className="my-6 text-slate-600">
            {filters
              ? "No customers match these filters."
              : "No customers yet. Customers appear after an incoming WhatsApp message."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto my-5">
              <table>
                <thead>
                  <tr>
                    {[
                      "Profile",
                      "Phone / ID",
                      "Consent",
                      "Tags",
                      "Registered",
                      "Last interaction",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((c) => (
                    <tr key={c._id}>
                      <td>
                        <button
                          className="profile"
                          onClick={() => select(c._id)}
                        >
                          {c.name || "View customer"}
                        </button>
                      </td>
                      <td>{c.phone || c.whatsappUserId}</td>
                      <td>
                        <span className={c.consentStatus}>
                          {c.consentStatus.replace("_", " ")}
                        </span>
                      </td>
                      <td>{c.tags.join(", ") || "—"}</td>
                      <td>{date(c.createdAt)}</td>
                      <td>{date(c.lastInteractionAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {current && (
              <form
                key={current._id}
                className="my-3 rounded-xl bg-slate-50 p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const tags = String(new FormData(e.currentTarget).get("tags"))
                    .split(",")
                    .map((v) => v.trim())
                    .filter(Boolean);
                  void perform(async () => {
                    await shopRequest(path + "/" + current._id, "PATCH", {
                      tags,
                    });
                    reload((v) => v + 1);
                  });
                }}
              >
                <h3 className="font-bold">
                  {current.name || "Unnamed profile"}
                </h3>
                <ConsentHistory path={path + "/" + current._id} />
                <p>WhatsApp ID · {current.whatsappUserId}</p>
                <p>Phone · {current.phone ?? "Unavailable"}</p>
                <p>
                  Source · {current.source === "qr" ? "QR message" : "WhatsApp"}{" "}
                  · {current.interactions} interactions since{" "}
                  {date(current.firstInteractionAt)}
                </p>
                <label>
                  Tags, separated by commas
                  <input name="tags" defaultValue={current.tags.join(", ")} />
                </label>
                <button disabled={busy}>Save tags</button>
                <button type="button" onClick={() => select("")}>
                  Close details
                </button>
                {owner && (
                  <button
                    disabled={busy}
                    className="danger"
                    type="button"
                    onClick={() => {
                      if (
                        confirm(
                          "Permanently delete this customer and consent history?",
                        )
                      )
                        void perform(async () => {
                          await shopRequest(
                            path + "/" + current._id,
                            "DELETE",
                            {},
                          );
                          select("");
                          reload((v) => v + 1);
                        });
                    }}
                  >
                    Delete customer
                  </button>
                )}
              </form>
            )}
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous page
            </button>{" "}
            Page {page} of {Math.ceil(data.total / 20)}{" "}
            <button
              disabled={page * 20 >= data.total}
              onClick={() => setPage(page + 1)}
            >
              Next page
            </button>
            {owner && (
              <div>
                <button
                  disabled={busy}
                  onClick={() => void perform(() => download("csv"))}
                >
                  Export CSV
                </button>
                <button
                  disabled={busy}
                  onClick={() => void perform(() => download("xlsx"))}
                >
                  Export Excel
                </button>
              </div>
            )}
          </>
        ))}
    </section>
  );
}
