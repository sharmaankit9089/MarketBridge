import { z } from "zod";
type SDK = {
  init: (options: object) => void;
  login: (
    callback: (r: { authResponse?: { code?: string } }) => void,
    options: object,
  ) => void;
};
declare global {
  interface Window {
    FB?: SDK;
  }
}
export async function prepare(appId: string, version: string) {
  if (!window.FB)
    await new Promise<void>((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "https://connect.facebook.net/en_US/sdk.js";
      tag.crossOrigin = "anonymous";
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error("Unable to load Meta signup."));
      document.head.append(tag);
    });
  if (!window.FB) throw new Error("Meta SDK unavailable.");
  window.FB.init({ appId, version, xfbml: false, autoLogAppEvents: false });
}
const finish = z.object({
  type: z.literal("WA_EMBEDDED_SIGNUP"),
  event: z.enum(["FINISH", "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING"]),
  data: z.object({
    waba_id: z.string(),
    phone_number_id: z.string().optional(),
  }),
});
export function launch(
  configId: string,
  coexistence: boolean,
  signal: AbortSignal,
) {
  return new Promise<{
    code: string;
    wabaId: string;
    phoneNumberId?: string;
    coexistence: boolean;
  }>((resolve, reject) => {
    let code: string | undefined, assets: z.infer<typeof finish> | undefined;
    const timer = setTimeout(cancel, 270000);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal.removeEventListener("abort", cancel);
    }
    function cancel() {
      cleanup();
      reject(new Error("Signup cancelled or expired. Start again."));
    }
    // The SDK code and the finish event can arrive in either order.
    function submit() {
      if (!code || !assets) return;
      cleanup();
      resolve({
        code,
        wabaId: assets.data.waba_id,
        phoneNumberId: assets.data.phone_number_id,
        coexistence: assets.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
      });
    }
    function receive(event: MessageEvent) {
      if (
        ![
          "https://www.facebook.com",
          "https://web.facebook.com",
          "https://business.facebook.com",
        ].includes(event.origin)
      )
        return;
      try {
        const data =
          typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (
          data?.type === "WA_EMBEDDED_SIGNUP" &&
          ["CANCEL", "ERROR"].includes(data.event)
        )
          return cancel();
        const parsed = finish.safeParse(data);
        if (parsed.success) {
          assets = parsed.data;
          submit();
        }
      } catch {
        return;
      }
    }
    window.addEventListener("message", receive);
    signal.addEventListener("abort", cancel);
    try {
      window.FB!.login(
        (response) => {
          code = response.authResponse?.code;
          if (!code) return cancel();
          submit();
        },
        {
          config_id: configId,
          response_type: "code",
          override_default_response_type: true,
          extras: {
            setup: {},
            ...(coexistence
              ? { featureType: "whatsapp_business_app_onboarding" }
              : {}),
          },
        },
      );
    } catch {
      cancel();
    }
  });
}
