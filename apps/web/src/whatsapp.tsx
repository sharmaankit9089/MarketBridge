import { useEffect, useState } from "react";
import { z } from "zod";
import { MessageCircle } from "lucide-react";
import { shopRequest } from "./auth.js";
import { prepare, launch } from "./meta-signup.js";
const configuration = z.object({
  mode: z.enum(["mock", "live"]),
  appId: z.string().optional(),
  configId: z.string().optional(),
  version: z.string().optional(),
  account: z
    .object({
      status: z.string(),
      displayPhoneNumber: z.string(),
      wabaId: z.string(),
      phoneNumberId: z.string(),
      quality: z.string().nullable(),
      limit: z.string().nullable(),
      coexistence: z.boolean(),
      expiresAt: z.string().nullable(),
      checkedAt: z.string(),
    })
    .nullable(),
});
const session = z.object({
  state: z.string(),
  mock: z
    .object({ code: z.string(), wabaId: z.string(), phoneNumberId: z.string() })
    .optional(),
});
export function WhatsApp({
  shopId,
  onStatus,
}: {
  shopId: string;
  onStatus: (connected: boolean) => void;
}) {
  const path = "/" + shopId + "/whatsapp";
  const [settings, setSettings] = useState<z.infer<typeof configuration>>(),
    [pending, setPending] = useState<z.infer<typeof session>>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [coexist, setCoexist] = useState(false),
    [pin, setPin] = useState("");
  const [controller] = useState(() => new AbortController());
  useEffect(() => {
    shopRequest(path)
      .then((data) => {
        if (!controller.signal.aborted) setSettings(configuration.parse(data));
      })
      .catch(() =>
        setError("Unable to load WhatsApp settings. Reopen the shop."),
      );
    return () => controller.abort();
  }, [path, controller]);
  const account = settings?.account;
  useEffect(() => {
    if (settings) onStatus(settings.account?.status === "connected");
  }, [settings, onStatus]);
  async function perform(action: string) {
    if (!settings) return;
    setBusy(true);
    setError("");
    try {
      if (action === "start") {
        if (settings.mode === "live")
          await prepare(settings.appId!, settings.version!);
        setPending(
          session.parse(await shopRequest(path + "/start", "POST", {})),
        );
        return;
      }
      let body: object = {};
      if (action === "complete" && pending) {
        const result = pending.mock
          ? { ...pending.mock, coexistence: coexist }
          : await launch(settings.configId!, coexist, controller.signal);
        if (controller.signal.aborted) return;
        body = {
          ...result,
          state: pending.state,
          ...(!result.coexistence && settings.mode === "live" ? { pin } : {}),
        };
      }
      if (action === "forget") {
        body = { localOnly: true };
        action = "disconnect";
      }
      setSettings(
        configuration.parse(
          await shopRequest(path + "/" + action, "POST", body),
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "WhatsApp unavailable.");
      try {
        setSettings(configuration.parse(await shopRequest(path)));
      } catch {
        /* retain the last known status */
      }
    } finally {
      setBusy(false);
      if (action !== "start") {
        setPending(undefined);
        setPin("");
      }
    }
  }
  return (
    <section aria-label="WhatsApp integration">
      <h2 className="flex items-center gap-2">
        <MessageCircle size={22} />
        WhatsApp integration
      </h2>
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}
      {settings && (
        <fieldset disabled={busy} className="min-w-0">
          <p className="text-sm font-semibold text-teal-800">
            {settings.mode === "mock" ? "Mock mode" : "Meta Cloud API"} ·{" "}
            {account?.status ?? "disconnected"}
          </p>
          {account && (
            <div className="my-3 text-sm leading-6">
              <strong>{account.displayPhoneNumber}</strong>
              <p>
                Messaging account {account.wabaId} · Phone ID{" "}
                {account.phoneNumberId}
              </p>
              <p>
                Quality {account.quality ?? "unavailable"} · Portfolio limit{" "}
                {account.limit ?? "unavailable"}
              </p>
              <p>
                Last checked {new Date(account.checkedAt).toLocaleString()}{" "}
                {account.coexistence ? "· Business App connected" : ""}
              </p>
              {account.expiresAt && (
                <p>
                  Authorization expires{" "}
                  {new Date(account.expiresAt).toLocaleDateString()}
                </p>
              )}
            </div>
          )}
          {pending ? (
            <div className="mt-4 rounded-xl bg-teal-50 p-4">
              <p>
                {settings.mode === "mock"
                  ? "Simulate authorization for this shop. No messages will be sent."
                  : "Choose the business account and verify your number in Meta."}
              </p>
              <label className="mt-3">
                <input
                  type="checkbox"
                  checked={coexist}
                  onChange={(e) => setCoexist(e.target.checked)}
                />{" "}
                Use an existing WhatsApp Business App number if eligible
              </label>
              {coexist && (
                <p className="mt-2 text-sm">
                  Meta determines eligibility. Continuing requests contact and
                  message history sync for this business.
                </p>
              )}
              {settings.mode === "live" && !coexist && (
                <label>
                  Six-digit registration PIN
                  <input
                    type="password"
                    autoComplete="off"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </label>
              )}
              <button
                disabled={
                  settings.mode === "live" && !coexist && !/^\d{6}$/.test(pin)
                }
                onClick={() => void perform("complete")}
              >
                {settings.mode === "mock"
                  ? "Authorize mock account"
                  : "Continue with Meta"}
              </button>
              <button
                onClick={() => {
                  setPending(undefined);
                  setPin("");
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button onClick={() => void perform("start")}>
                {account ? "Reconnect WhatsApp" : "Connect WhatsApp"}
              </button>
              {account && (
                <>
                  <button onClick={() => void perform("health")}>
                    Check connection
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      if (
                        confirm(
                          "Stop webhook delivery for this account and disconnect?",
                        )
                      )
                        void perform("disconnect");
                    }}
                  >
                    Disconnect
                  </button>
                  {(account.status === "attention" || error) && (
                    <button
                      className="danger"
                      onClick={() => {
                        if (
                          confirm(
                            "Remove local credentials only? You must revoke the integration separately in Meta.",
                          )
                        )
                          void perform("forget");
                      }}
                    >
                      Remove locally
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {busy && (
            <p role="status">Waiting for authorization or connection check…</p>
          )}
        </fieldset>
      )}
    </section>
  );
}
