import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { z } from "zod";
const base =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5000/api/v1";
let access = "";
let refreshing: Promise<void> | undefined;
const userSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
});
const envelope = z.object({
  success: z.boolean(),
  message: z.string().optional(),
  data: z.unknown().optional(),
  error: z
    .object({ code: z.string().optional(), message: z.string() })
    .optional(),
});
async function request(
  path: string,
  body?: object,
  retry = false,
  method?: string,
  key?: string,
): Promise<z.infer<typeof envelope>> {
  const result = await fetch(
    base + (path.startsWith("/") ? path : "/auth/" + path),
    {
      method: method ?? (body ? "POST" : "GET"),
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-MarketBridge": "1",
        ...(key ? { "Idempotency-Key": key } : {}),
        ...(access ? { Authorization: "Bearer " + access } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  const response = envelope.parse(await result.json());
  if (
    result.status === 401 &&
    retry &&
    response.error?.code === "UNAUTHORIZED"
  ) {
    await refresh();
    return request(path, body, false, method, key);
  }
  if (!response.success)
    throw new Error(response.error?.message ?? "Please try again.");
  return response;
}
function refresh() {
  refreshing ??= request("refresh", {})
    .then((r) => {
      access = z.object({ accessToken: z.string() }).parse(r.data).accessToken;
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
export async function overviewRequest(q: string) {
  return (await request("/dashboard?" + q, undefined, true)).data;
}
export async function billingRequest(body?: object, shopId?: string, page = 1) {
  return (
    await request(
      "/billing" +
        (body ? "" : "?page=" + page + (shopId ? "&shopId=" + shopId : "")),
      body,
      true,
    )
  ).data;
}
export async function campaignRequest(
  shop: string,
  path = "",
  body?: object,
  key?: string,
  page = 1,
) {
  return (
    await request(
      "/campaigns" + path + "?shopId=" + shop + "&page=" + page,
      body,
      true,
      body ? "POST" : "GET",
      key,
    )
  ).data;
}
export async function shopRequest(path: string, method = "GET", body?: object) {
  return (await request("/shops" + path, body, true, method)).data;
}
export async function currentUser() {
  return userSchema.parse((await request("me", undefined, true)).data);
}
const pages = {
  register: ["Create your account", "Register", "name email password"],
  login: ["Welcome back", "Sign in", "email password"],
  forgot: ["Forgot your password?", "Send reset link", "email"],
  resend: ["Verify your email", "Resend verification", "email"],
  verify: ["Confirm your email", "Verify email", ""],
  reset: ["Choose a new password", "Reset password", "newPassword"],
  account: ["Your account", "Change password", "currentPassword newPassword"],
} as const;
const labels: Record<string, string> = {
  name: "Full name",
  email: "Email address",
  password: "Password",
  newPassword: "New password",
  currentPassword: "Current password",
};
export type Page = keyof typeof pages;
export function AuthPage({ page }: { page: Page }) {
  const [title, action, fields] = pages[page];
  const [token] = useState(() =>
    new URLSearchParams(location.hash.split("?")[1]).get("token"),
  );
  const [user, setUser] = useState<z.infer<typeof userSchema>>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    if (token) history.replaceState(null, "", location.pathname + "#/" + page);
    if (page === "account") {
      void request("me", undefined, true)
        .then((r) => setUser(userSchema.parse(r.data)))
        .catch(() => navigate("/login", { replace: true }));
    }
  }, [page, navigate, token]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const path = {
      forgot: "forgot-password",
      resend: "resend-verification",
      verify: "verify-email",
      reset: "reset-password",
      account: "change-password",
      register: "register",
      login: "login",
    }[page];
    setBusy(true);
    setMessage("");
    try {
      const response = await request(
        path,
        token ? { ...values, token } : values,
        page === "account",
      );
      if (page === "login") {
        access = z
          .object({ accessToken: z.string() })
          .parse(response.data).accessToken;
        navigate("/account");
        return;
      }
      form.reset();
      if (page === "account") {
        access = "";
        navigate("/login");
        return;
      }
      setMessage(
        page === "verify"
          ? "Email verified. You can sign in."
          : page === "reset"
            ? "Password updated. Sign in again."
            : (response.message ?? "Done"),
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await request("logout", {}, true);
      access = "";
      navigate("/login", { replace: true });
    } catch {
      setMessage("Could not sign out. Please retry.");
    }
  }
  return (
    <main className="auth-view grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top_left,#c8f1e8,transparent_55%)] p-5">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-teal-950/5 sm:p-10">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-teal-900"
        >
          <img className="size-8" src="/mark.svg" alt="" /> MarketBridge
        </Link>
        <h1 className="mt-8 mb-5 text-3xl font-semibold tracking-tight">
          {title}
        </h1>
        {user && (
          <div className="mb-5 rounded-xl bg-teal-50 p-4">
            <ShieldCheck className="float-right text-teal-700" />
            <strong>{user.name}</strong>
            <p className="break-all text-sm">{user.email}</p>
            <Link
              className="mt-3 inline-block font-semibold text-teal-800 underline"
              to={user.role === "SUPER_ADMIN" ? "/admin" : "/shops"}
            >
              {user.role === "SUPER_ADMIN" ? "Manage businesses" : "My shops"}
            </Link>
          </div>
        )}
        {page !== "account" || user ? (
          <form onSubmit={submit} className="space-y-4">
            {fields
              .split(" ")
              .filter(Boolean)
              .map((key) => (
                <label className="block text-sm font-medium" key={key}>
                  {labels[key]}
                  <input
                    required
                    name={key}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-teal-700"
                    type={
                      key === "name"
                        ? "text"
                        : key === "email"
                          ? "email"
                          : "password"
                    }
                    autoComplete={
                      key === "name" || key === "email"
                        ? key
                        : key === "currentPassword" || page === "login"
                          ? "current-password"
                          : "new-password"
                    }
                    minLength={key.toLowerCase().includes("password") ? 12 : 1}
                  />
                </label>
              ))}
            {(page === "register" || fields.includes("newPassword")) && (
              <p className="text-sm text-slate-600">
                Use at least 12 characters, up to 72 bytes.
              </p>
            )}
            <button
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-800 p-3 font-medium text-white hover:bg-teal-900 disabled:opacity-60"
            >
              {busy ? "Please wait…" : action}
              <ArrowRight size={17} />
            </button>
          </form>
        ) : (
          <p>Checking session…</p>
        )}
        {message && (
          <p role="status" className="mt-4 rounded-lg bg-slate-100 p-3 text-sm">
            {message}
          </p>
        )}
        <nav className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm font-semibold text-teal-800">
          {page === "account" ? (
            <button onClick={logout}>Sign out</button>
          ) : (
            <>
              {page !== "login" && <Link to="/login">Sign in</Link>}
              {page === "login" && (
                <>
                  <Link to="/register">Create account</Link>
                  <Link to="/forgot">Forgot password?</Link>
                </>
              )}
              {(page === "register" || page === "login") && (
                <Link to="/resend">Resend verification</Link>
              )}
            </>
          )}
        </nav>
      </section>
    </main>
  );
}
export const authPages = Object.keys(pages) as Page[];
