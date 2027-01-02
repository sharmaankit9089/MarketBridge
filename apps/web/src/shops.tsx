import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Building2, CheckCircle2, Circle } from "lucide-react";
import { z } from "zod";
import {
  directory,
  workspace,
  capabilities,
  eventSchema,
  ticketSchema,
  type Workspace,
} from "@mb/shared";
import { currentUser, shopRequest } from "./auth.js";
import { Overview, adminMenu, shopsMenu } from "./overview.js";
import { Logo, Theme } from "./public.js";
import { Billing } from "./billing.js";
import { Campaigns } from "./campaigns.js";
import { Templates } from "./templates.js";
import { CustomerPanel, QrPanel } from "./customers.js";
import { WhatsApp } from "./whatsapp.js";
import "./shops.css";

type Action = (path: string, body: object, method?: string) => Promise<void>;
const fields = {
  name: "Business name",
  publicId: "Public ID",
  category: "Category",
  email: "Business email",
  phone: "Phone",
  address: "Address",
  description: "Description",
  logo: "Logo URL",
  timezone: "Time zone",
};
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return new FormData(e.currentTarget);
}
function Profile({ data, act }: { data?: Workspace; act: Action }) {
  const shop = data?.shop;
  const staff = data?.role === "SHOP_STAFF";
  const locked =
    shop?.status === "suspended" ||
    data?.role === "SUPER_ADMIN" ||
    (staff && !data?.permissions.includes("profile"));
  return (
    <section>
      <h2>{shop ? "Business profile" : "Create your shop"}</h2>
      <form
        onSubmit={(e) =>
          void act(
            shop ? "/" + shop._id : "",
            Object.fromEntries(values(e)),
            shop ? "PUT" : "POST",
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {Object.entries(fields).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type={
                  key === "email" ? "email" : key === "logo" ? "url" : "text"
                }
                readOnly={
                  locked ||
                  (staff &&
                    ["email", "phone", "timezone", "publicId"].includes(key))
                }
                required={!["logo", "description"].includes(key)}
                defaultValue={
                  shop?.[key as keyof typeof fields] ??
                  (key === "timezone" ? "Asia/Kolkata" : "")
                }
                placeholder={
                  key === "logo"
                    ? "https://… (optional)"
                    : key === "publicId"
                      ? "your-shop"
                      : key === "phone"
                        ? "+919876543210"
                        : ""
                }
              />
            </label>
          ))}
          <label>
            Preferred language
            <select
              name="language"
              defaultValue={shop?.language ?? "en"}
              disabled={staff || locked}
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </label>
          {staff && (
            <input type="hidden" name="language" value={shop?.language} />
          )}
        </div>
        {!locked && <button>{shop ? "Save changes" : "Create shop"}</button>}
      </form>
    </section>
  );
}
function Team({ data, act }: { data: Workspace; act: Action }) {
  const path = "/" + data.shop._id + "/staff";
  return (
    <section>
      <h2>Staff access</h2>
      {[...data.staff, undefined].map((member) => (
        <form
          key={member ? member._id + member.permissions.join() : "new"}
          className="border-t border-slate-100 py-3"
          onSubmit={(e) => {
            const form = e.currentTarget,
              fields = values(e),
              permissions = fields.getAll("permission");
            if (member)
              void act(path + "/" + member._id, { permissions }, "PATCH");
            else
              void act(path, { email: fields.get("email"), permissions }).then(
                () => form.reset(),
              );
          }}
        >
          {member ? (
            <p>
              {member.email} · {member.status}
            </p>
          ) : (
            <label>
              Staff email
              <input type="email" name="email" required />
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-4">
            {capabilities.map((p) => (
              <label key={p}>
                <input
                  name="permission"
                  type="checkbox"
                  value={p}
                  defaultChecked={member?.permissions.includes(p)}
                />{" "}
                {p}
              </label>
            ))}
          </div>
          <button>{member ? "Save permissions" : "Invite staff"}</button>
          {member && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (confirm("Remove access for " + member.email + "?"))
                  void act(path + "/" + member._id, {}, "DELETE");
              }}
            >
              Remove
            </button>
          )}
        </form>
      ))}
    </section>
  );
}
function Details({
  data,
  act,
  panel,
}: {
  panel: string;
  data: Workspace;
  act: Action;
}) {
  const { shop, role } = data;
  const [connected, setConnected] = useState(
    shop.integrationStatus === "connected",
  );
  const [hasQr, setHasQr] = useState(
    data.steps.some((step) => step.name === "QR code" && step.done),
  );
  const steps = data.steps.map((step) =>
    step.name === "QR code"
      ? { ...step, done: connected && hasQr }
      : step.name === "WhatsApp connection"
        ? { ...step, done: connected }
        : step,
  );
  const path = "/" + shop._id,
    admin = role === "SUPER_ADMIN",
    owner = role === "SHOP_OWNER";
  const action =
    shop.status === "active"
      ? "suspend"
      : shop.status === "pending"
        ? "approve"
        : "reactivate";
  return (
    <>
      {(admin || panel === "overview") && (
        <section>
          <p className="text-xs font-semibold tracking-wide text-teal-800">
            {role.replaceAll("_", " ")} · {shop.status.toUpperCase()}
          </p>
          <h1 className="mt-2 text-3xl font-bold">{shop.name}</h1>
          <p className="mt-2 text-sm text-slate-600">
            /{shop.publicId} · {shop.category}
          </p>
          {admin && (
            <button
              className={action === "suspend" ? "danger" : "capitalize"}
              onClick={() => {
                if (
                  action !== "suspend" ||
                  confirm("Suspend this shop and block its operational access?")
                )
                  void act(path + "/status", { action });
              }}
            >
              {action} shop
            </button>
          )}
          <h3 className="mt-6 font-semibold">
            Onboarding · {steps.filter((s) => s.done).length} of {steps.length}
          </h3>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {steps.map((step) => (
              <p key={step.name} className="flex items-center gap-2">
                {step.done ? (
                  <CheckCircle2 size={17} className="text-teal-700" />
                ) : (
                  <Circle size={17} className="text-slate-400" />
                )}
                {step.name}
              </p>
            ))}
          </div>
          {role === "SHOP_STAFF" && (
            <p className="mt-5">
              Permissions: {data.permissions.join(", ") || "View only"}
            </p>
          )}
        </section>
      )}
      {!admin &&
        (owner || data.permissions.includes("analytics")) &&
        ["overview", "analytics"].includes(panel) && (
          <Overview shopId={shop._id} tab={panel} />
        )}
      {!admin &&
        ["qr", "templates", "campaigns"].includes(panel) &&
        !connected && (
          <section>Connect WhatsApp first to use this tool.</section>
        )}
      {!admin && panel === "campaigns" && connected && !data.canCampaign && (
        <section>
          Campaigns require an active plan with campaign access.
        </section>
      )}
      {!admin &&
        shop.status !== "active" &&
        [
          "customers",
          "whatsapp",
          "templates",
          "qr",
          "campaigns",
          "team",
        ].includes(panel) && (
          <section>This tool requires an approved, active shop.</section>
        )}
      {owner && panel === "notifications" && (
        <section>
          <h2>Notifications</h2>
          {!data.notifications.length && <p>No notifications yet.</p>}
          {data.notifications.map((n) => (
            <p key={n._id} className="mb-2 text-sm">
              {n.message}
            </p>
          ))}
        </section>
      )}
      {(admin || panel === "settings") && <Profile data={data} act={act} />}
      {panel === "whatsapp" && owner && shop.status === "active" && (
        <WhatsApp key={shop._id} shopId={shop._id} onStatus={setConnected} />
      )}
      {panel === "qr" && owner && shop.status === "active" && connected && (
        <QrPanel
          shopId={shop._id}
          name={shop.name}
          logo={shop.logo}
          onReady={setHasQr}
        />
      )}
      {panel === "customers" &&
        shop.status === "active" &&
        (owner || (!admin && data.permissions.includes("customers"))) && (
          <CustomerPanel shopId={shop._id} owner={owner} />
        )}
      {panel === "templates" &&
        shop.status === "active" &&
        connected &&
        (owner || (!admin && data.permissions.includes("templates"))) && (
          <Templates shopId={shop._id} />
        )}
      {panel === "billing" && owner && <Billing shopId={shop._id} />}
      {panel === "campaigns" && data.canCampaign && connected && !admin && (
        <Campaigns shop={shop._id} />
      )}
      {panel === "team" && owner && shop.status === "active" && (
        <Team data={data} act={act} />
      )}
      {((panel === "help" && owner) || admin) && (
        <section>
          <h2>Support requests</h2>
          {data.support.map((t) => (
            <article
              className="mb-4 border-b border-slate-200 pb-4"
              key={t._id}
            >
              <strong>
                {t.subject} · {t.status}
              </strong>
              <p>{t.body}</p>
              {t.reply && <p className="mt-2 text-teal-800">{t.reply}</p>}
              {admin && t.status === "open" && (
                <form
                  onSubmit={(e) =>
                    void act(
                      path + "/support/" + t._id + "/resolve",
                      Object.fromEntries(values(e)),
                    )
                  }
                >
                  <label>
                    Reply
                    <textarea name="reply" required />
                  </label>
                  <button>Resolve request</button>
                </form>
              )}
            </article>
          ))}
          {owner && (
            <form
              onSubmit={(e) => {
                const form = e.currentTarget;
                void act(path + "/support", Object.fromEntries(values(e))).then(
                  () => form.reset(),
                );
              }}
            >
              <label>
                Subject
                <input name="subject" required minLength={3} />
              </label>
              <label>
                Request
                <textarea name="body" required minLength={3} />
              </label>
              <button>Send request</button>
            </form>
          )}
        </section>
      )}
      {admin && (
        <section>
          <h2>Account activity</h2>
          {data.activity.map((a) => (
            <p className="mb-2 text-sm" key={a._id}>
              {new Date(a.createdAt).toLocaleString()} · {a.action} ·{" "}
              {a.actorId}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
const platform = z.object({
  page: z.number(),
  total: z.number(),
  items: z.array(z.union([ticketSchema, eventSchema])),
});
export function Shops({ platformOnly = false }: { platformOnly?: boolean }) {
  const [panel, select] = useState("overview");
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(false),
    [uid, setUid] = useState("");
  const [list, setList] = useState<z.infer<typeof directory>>();
  const [detail, setDetail] = useState<Workspace>();
  const [error, setError] = useState(""),
    [filter, setFilter] = useState(""),
    [busy, setBusy] = useState(false);
  const [feed, setFeed] = useState<z.infer<typeof platform>>(),
    [view, setView] = useState("shops");
  async function load(id?: string, query = filter) {
    const result = directory.parse(await shopRequest(query));
    setList(result);
    setDetail(id ? workspace.parse(await shopRequest("/" + id)) : undefined);
  }
  useEffect(() => {
    currentUser()
      .then((user) => {
        if (platformOnly !== (user.role === "SUPER_ADMIN")) {
          navigate(platformOnly ? "/shops" : "/admin", { replace: true });
          return;
        }
        setAdmin(user.role === "SUPER_ADMIN");
        setUid(user.id);
        void load().catch((e) => setError(e.message));
      })
      .catch(() => navigate("/login"));
  }, []);
  async function run(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const act: Action = (path, body, method = "POST") =>
    run(async () => {
      const result = await shopRequest(path, method, body);
      const id =
        path === ""
          ? z.object({ _id: z.string() }).parse(result)._id
          : path.endsWith("/accept")
            ? z.object({ shopId: z.string() }).parse(result).shopId
            : detail?.shop._id;
      await load(id);
      if (path === "" || path.endsWith("/accept")) select("overview");
    });
  function browse(tab: string, page = 1, query = filter) {
    select(tab === "shops" ? "businesses" : tab);
    void run(async () => {
      if (tab === "shops") {
        const params = new URLSearchParams(query);
        params.set("page", String(page));
        const next = "?" + params.toString();
        await load(undefined, next);
        setFilter(next);
        setFeed(undefined);
      } else {
        setFeed(
          platform.parse(
            await shopRequest("/platform/" + tab + "?page=" + page),
          ),
        );
        setDetail(undefined);
      }
      setView(tab);
    });
  }
  function open(id: string) {
    select(admin ? "businesses" : "overview");
    void run(async () => {
      setDetail(workspace.parse(await shopRequest("/" + id)));
      setView("shops");
      setFeed(undefined);
      window.scrollTo(0, 0);
    });
  }
  const current = feed ?? list;
  const menu = admin
    ? adminMenu
    : detail
      ? shopsMenu.filter(
          ([key]) =>
            detail.role === "SHOP_OWNER" ||
            key === "overview" ||
            detail.permissions.some(
              (p) => p === key || (p === "profile" && key === "settings"),
            ),
        )
      : [];
  function choose(key: string) {
    if (admin && ["support", "audit", "businesses"].includes(key))
      browse(key === "businesses" ? "shops" : key);
    else {
      if (admin) {
        setDetail(undefined);
        setFeed(undefined);
        setView("shops");
      }
      if (!admin && detail && panel === "billing")
        openFromBilling(detail.shop._id);
      select(key);
    }
    window.scrollTo(0, 0);
  }
  function openFromBilling(id: string) {
    void run(async () =>
      setDetail(workspace.parse(await shopRequest("/" + id))),
    );
  }
  if (!list)
    return (
      <main className="wrap content">
        <p role="status">{error || "Loading workspace..."}</p>
        {error && (
          <button className="cta" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </main>
    );
  return (
    <div
      className={
        "workspace " +
        (admin ? "platform " : "") +
        (menu.length ? "withrail" : "")
      }
    >
      {menu.length > 0 && (
        <aside>
          <Logo />
          <strong>{admin ? "Super Admin" : detail?.shop.name}</strong>
          <nav aria-label={admin ? "Admin navigation" : "Shop navigation"}>
            {menu.map(([key, label, Icon]) => (
              <button
                key={key}
                aria-current={panel === key ? "page" : undefined}
                onClick={() => choose(key)}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </nav>
        </aside>
      )}
      <div className="desk">
        <header>
          {menu.length ? (
            <strong>{menu.find(([key]) => key === panel)?.[1]}</strong>
          ) : (
            <Logo />
          )}
          <Theme />
          <Link to="/account">Account</Link>
        </header>
        <main className="shops">
          {busy && <p role="status">Updating workspace...</p>}
          {error && (
            <p
              role="alert"
              className="sticky top-2 z-10 mb-4 rounded-xl bg-rose-100 p-4 text-rose-900"
            >
              {error}
            </p>
          )}
          <fieldset disabled={busy} className="min-w-0">
            {(detail || admin) && (
              <nav className="mb-5">
                <button onClick={() => browse("shops")}>All shops</button>
                {admin && (
                  <>
                    <button onClick={() => browse("support")}>
                      Open requests
                    </button>
                    <button onClick={() => browse("audit")}>Audit log</button>
                  </>
                )}
              </nav>
            )}
            {admin &&
              !detail &&
              [
                "overview",
                "subscriptions",
                "campaigns",
                "integrations",
                "settings",
              ].includes(panel) && <Overview key={panel} tab={panel} />}
            {admin &&
              !detail &&
              ["overview", "plans", "payments"].includes(panel) && (
                <Billing key={panel} area={panel} />
              )}
            {detail ? (
              <Details
                panel={panel}
                data={detail}
                act={act}
                key={detail.shop._id + detail.shop.updatedAt}
              />
            ) : (
              (!admin ||
                ["businesses", "support", "audit"].includes(panel)) && (
                <>
                  <h1 className="mb-6 text-3xl font-semibold tracking-tight">
                    {view === "support"
                      ? "Open requests"
                      : view === "audit"
                        ? "Audit log"
                        : admin
                          ? "Registered businesses"
                          : "My shops"}
                  </h1>
                  {feed ? (
                    <section>
                      {feed.items.map((item) => (
                        <div
                          key={item._id}
                          className="mb-4 border-b border-slate-200 pb-4"
                        >
                          <p>
                            {"subject" in item
                              ? item.subject
                              : item.action +
                                " · " +
                                new Date(item.createdAt).toLocaleString() +
                                " · " +
                                item.actorId}
                          </p>
                          <button onClick={() => open(item.shopId)}>
                            View shop · {item.shopId}
                          </button>
                        </div>
                      ))}
                      {!feed.total && "No entries"}
                    </section>
                  ) : (
                    list && (
                      <>
                        {admin && (
                          <section>
                            <form
                              className="flex flex-wrap items-end gap-3"
                              onSubmit={(e) => {
                                const query = new URLSearchParams();
                                for (const [k, v] of values(e))
                                  if (v) query.set(k, String(v));
                                browse("shops", 1, query.toString());
                              }}
                            >
                              <label>
                                Search
                                <input
                                  name="q"
                                  placeholder="Name, ID, email or phone"
                                  defaultValue={
                                    new URLSearchParams(filter).get("q") ?? ""
                                  }
                                />
                              </label>
                              <label>
                                Status
                                <select
                                  name="status"
                                  defaultValue={
                                    new URLSearchParams(filter).get("status") ??
                                    ""
                                  }
                                >
                                  <option value="">All</option>
                                  {["pending", "active", "suspended"].map(
                                    (s) => (
                                      <option key={s}>{s}</option>
                                    ),
                                  )}
                                </select>
                              </label>
                              <label>
                                Next step
                                <select
                                  name="onboarding"
                                  defaultValue={
                                    new URLSearchParams(filter).get(
                                      "onboarding",
                                    ) ?? ""
                                  }
                                >
                                  <option value="">All</option>
                                  {[
                                    "approval",
                                    "subscription",
                                    "whatsapp",
                                    "qr",
                                    "ready",
                                  ].map((s) => (
                                    <option key={s}>{s}</option>
                                  ))}
                                </select>
                              </label>
                              <button>Filter</button>
                            </form>
                          </section>
                        )}
                        {list.invitations.map((m) => (
                          <section key={m._id}>
                            <strong>{m.name}</strong>
                            <p>{m.permissions.join(", ") || "View only"}</p>
                            <button
                              onClick={() =>
                                void act(
                                  "/invitations/" + m._id + "/accept",
                                  {},
                                )
                              }
                            >
                              Accept invitation
                            </button>
                          </section>
                        ))}
                        {list.shops.map((shop) => (
                          <section key={shop._id}>
                            <p className="flex items-center gap-3">
                              <Building2 />
                              {shop.name} · {shop.status}
                            </p>{" "}
                            {admin && (
                              <small>
                                {shop.onboardingStatus === "ready"
                                  ? "Setup complete"
                                  : "Next step - " + shop.onboardingStatus}
                              </small>
                            )}
                            <button onClick={() => open(shop._id)}>
                              Open shop
                            </button>
                          </section>
                        ))}
                        {admin && !list.total && <p>No matching shops</p>}
                        {!admin &&
                          list.page === 1 &&
                          !list.shops.some((s) => s.ownerId === uid) && (
                            <Profile act={act} />
                          )}
                      </>
                    )
                  )}
                  {current && current.total > 20 && (
                    <nav>
                      <button
                        disabled={current.page === 1}
                        onClick={() => browse(view, current.page - 1)}
                      >
                        Previous
                      </button>
                      {current.page}
                      <button
                        disabled={current.page * 20 >= current.total}
                        onClick={() => browse(view, current.page + 1)}
                      >
                        Next
                      </button>
                    </nav>
                  )}
                </>
              )
            )}
          </fieldset>
        </main>
      </div>
    </div>
  );
}
