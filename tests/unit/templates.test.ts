import { it, expect } from "vitest";
import { templateDraft, preview } from "@mb/shared";
import { parseEnv } from "@mb/config";
import type { Customer, MessageTemplate, WhatsAppAccount } from "@mb/database";
import {
  messagePolicy,
  serviceOpen,
} from "../../apps/api/src/modules/whatsapp/provider.js";
import { submission } from "../../apps/api/src/modules/templates/service.js";
it("validates placeholders, samples, media handles and button payloads", () => {
  const draft = {
    name: "test_offer",
    body: "Hello {{1}}, welcome to {{2}}!",
    language: "hi",
    examples: ["Asha", "Delhi"],
    header: "IMAGE",
    mediaHandle: "4:fake",
    buttons: ["Details"],
    footer: "Reply STOP",
  };
  expect(preview(draft.body, draft.examples)).toBe(
    "Hello Asha, welcome to Delhi!",
  );
  expect(submission(templateDraft.parse(draft)).components).toMatchObject([
    { format: "IMAGE", example: { header_handle: ["4:fake"] } },
    { type: "BODY", example: { body_text: [draft.examples] } },
    { type: "FOOTER" },
    { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Details" }] },
  ]);
  for (const invalid of [
    { examples: [] },
    { body: "Hi {{2}},{{1}}!" },
    { buttons: ["A", "a"] },
    { mediaHandle: "" },
    { status: "APPROVED" },
    { language: "bogus" },
  ])
    expect(templateDraft.safeParse({ ...draft, ...invalid }).success).toBe(
      false,
    );
});
it("closes service at 24 hours and gates paid marketing separately", () => {
  const env = parseEnv({ NODE_ENV: "test", WA_MARKETING_UNIT_COST: "0.77" });
  const now = new Date(),
    yesterday = new Date(+now - 86400000);
  expect(serviceOpen(yesterday, now)).toBe(false);
  expect(serviceOpen(new Date(+yesterday + 1), now)).toBe(true);
  expect(serviceOpen(new Date(+now + 1), now)).toBe(false);
  const account = {
    _id: "a",
    shopId: "s",
    status: "connected",
    mode: "mock",
    wabaId: "w",
  } as WhatsAppAccount;
  const customer = {
    shopId: "s",
    lastInboundAt: yesterday,
    inboundConnection: "a",
    consentWaba: "w",
    marketingConsent: true,
    consentStatus: "subscribed",
  } as Customer;
  const template = {
    shopId: "s",
    mode: "mock",
    wabaId: "w",
    category: "MARKETING",
    status: "APPROVED",
    supported: true,
    providerId: "123",
    syncedAt: now,
  } as MessageTemplate;
  expect(messagePolicy(customer, account, env, undefined, now)).toMatchObject({
    allowed: false,
    unitCost: null,
  });
  expect(messagePolicy(customer, account, env, template, now)).toMatchObject({
    allowed: true,
    unitCost: 0.77,
  });
  for (const change of [
    { status: "PAUSED" },
    { status: "PENDING" },
    { category: "UTILITY" },
    { shopId: "b" },
    { wabaId: "z" },
    { syncedAt: yesterday },
    { supported: false },
  ])
    expect(
      messagePolicy(customer, account, env, { ...template, ...change }, now)
        .allowed,
    ).toBe(false);
  expect(
    messagePolicy(
      { ...customer, marketingConsent: false },
      account,
      env,
      template,
      now,
    ).allowed,
  ).toBe(false);
});
