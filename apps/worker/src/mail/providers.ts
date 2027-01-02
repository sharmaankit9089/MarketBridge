import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import type { Settings } from "@mb/config";
import type { MailKind } from "@mb/database";

export const templates: Record<MailKind, [string, string]> = {
  verify: [
    "Verify your email",
    "Confirm your email address to activate your MarketBridge account.",
  ],
  welcome: [
    "Welcome to MarketBridge",
    "Your email is confirmed. You can now sign in.",
  ],
  reset: [
    "Reset your password",
    "Choose a new password. If you did not request a reset, ignore this message.",
  ],
  changed: [
    "Password changed",
    "Your password changed and all sessions were signed out. Contact support immediately if this was unexpected.",
  ],
  subscription: [
    "Subscription confirmed",
    "Your MarketBridge subscription is active. Review your plan in billing.",
  ],
  paid: [
    "Payment received",
    "Your payment was successful. Your receipt is available in billing.",
  ],
  failed: [
    "Payment unsuccessful",
    "We could not process your payment. Review your payment method in billing.",
  ],
  cancelled: [
    "Subscription cancelled",
    "Your MarketBridge subscription was cancelled. Review available plans in billing.",
  ],
  expiry: [
    "Subscription expiring soon",
    "Check your renewal date in billing to avoid an interruption.",
  ],
  invitation: [
    "Staff invitation",
    "You have been invited to join a shop on MarketBridge. Register or sign in with this email address, then open Shops and review your invitation.",
  ],
  notice: [
    "Important account update",
    "Your account settings changed. Review your account and contact support if this was unexpected.",
  ],
};
export function render(kind: MailKind, link?: string) {
  const [subject, body] = templates[kind];
  const htmlContent =
    '<main style="font:16px/1.6 Arial;color:#143132;max-width:540px;margin:auto"><strong style="color:#087569">MarketBridge</strong><h1>' +
    subject +
    "</h1><p>" +
    body +
    "</p>" +
    (link
      ? '<p><a style="color:#087569" href="' +
        link.replaceAll("&", "&amp;").replaceAll('"', "&quot;") +
        '">' +
        subject +
        "</a></p>"
      : "") +
    "<hr><small>MarketBridge · Connect. Engage. Grow.</small></main>";
  return {
    subject,
    textContent: [subject, body, link, "MarketBridge"]
      .filter(Boolean)
      .join("\n\n"),
    htmlContent,
  };
}
type Letter = ReturnType<typeof render> & { email: string; id: string };
export interface EmailProvider {
  send(letter: Letter): Promise<string>;
}
export class MockEmailProvider implements EmailProvider {
  constructor(private directory = join(homedir(), ".marketbridge-mail")) {}
  async send(letter: Letter) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await writeFile(
      join(this.directory, letter.id + ".html"),
      '<!doctype html><meta charset="utf-8"><title>' +
        letter.subject +
        "</title><p>To " +
        letter.email.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
        "</p>" +
        letter.htmlContent,
      { mode: 0o600 },
    );
    return "mock-" + letter.id;
  }
}
export class DeliveryError extends Error {
  constructor(
    readonly permanent: boolean,
    readonly delay = 0,
  ) {
    super("Email provider rejected request");
  }
}
export class BrevoEmailProvider implements EmailProvider {
  constructor(
    private env: Settings,
    private post: typeof fetch = fetch,
  ) {}
  async send({ subject, textContent, htmlContent, email }: Letter) {
    const env = this.env;
    const response = await this.post(env.BREVO_API_BASE_URL + "/smtp/email", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "api-key": env.BREVO_API_KEY!,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: env.BREVO_SENDER_NAME, email: env.BREVO_SENDER_EMAIL },
        to: [{ email }],
        replyTo: env.BREVO_REPLY_TO_EMAIL
          ? { email: env.BREVO_REPLY_TO_EMAIL }
          : undefined,
        subject,
        textContent,
        htmlContent,
      }),
    });
    if (!response.ok) {
      const retry = Number(response.headers.get("retry-after"));
      throw new DeliveryError(
        response.status < 500 && ![408, 429].includes(response.status),
        response.status === 429
          ? Math.min(86400, Math.max(1, retry || 60)) * 1000
          : 0,
      );
    }
    const data = (await response.json()) as { messageId?: string };
    if (!data.messageId) throw new DeliveryError(false);
    return data.messageId;
  }
}
