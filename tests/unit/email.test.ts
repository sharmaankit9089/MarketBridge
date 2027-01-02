import { it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { parseEnv } from "@mb/config";
import {
  BrevoEmailProvider,
  render,
  templates,
} from "../../apps/worker/src/mail/providers.js";
import type { MailKind } from "@mb/database";
const env = parseEnv({
  BREVO_API_KEY: randomBytes(32).toString("hex"),
  BREVO_SENDER_EMAIL: "sender@example.org",
});
const letter = { ...render("welcome"), id: "test", email: "user@example.org" };
it("renders eleven branded multipart templates", () => {
  expect(Object.keys(templates)).toHaveLength(11);
  for (const kind of Object.keys(templates) as MailKind[]) {
    const mail = render(kind);
    expect(mail.htmlContent).toContain("MarketBridge");
    expect(mail.textContent).toContain(mail.subject);
  }
});
it("requires live settings", () => {
  expect(() => parseEnv({ EMAIL_PROVIDER_MODE: "live" })).toThrow();
  expect(() =>
    parseEnv({ BREVO_API_BASE_URL: "http://example.org" }),
  ).toThrow();
});
it("sends server-side Brevo JSON and tracks message id through a fake transport", async () => {
  const provider = new BrevoEmailProvider(env, async (url, options) => {
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(new Headers(options?.headers).get("api-key")).toBe(
      env.BREVO_API_KEY,
    );
    expect(options?.method).toBe("POST");
    expect(JSON.parse(String(options?.body))).toMatchObject({
      to: [{ email: letter.email }],
      sender: { email: env.BREVO_SENDER_EMAIL },
      textContent: letter.textContent,
      htmlContent: letter.htmlContent,
    });
    return Response.json({ messageId: "id" }, { status: 201 });
  });
  expect(await provider.send(letter)).toBe("id");
});
it.each([
  [429, false, 3000],
  [503, false, 0],
  [400, true, 0],
] as const)("classifies HTTP %i", async (status, permanent, delay) => {
  const provider = new BrevoEmailProvider(
    env,
    async () => new Response("", { status, headers: { "retry-after": "3" } }),
  );
  await expect(provider.send(letter)).rejects.toMatchObject({
    permanent,
    delay,
  });
});
