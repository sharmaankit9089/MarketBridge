import { it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { parseEnv } from "@mb/config";
import { MetaWhatsAppProvider } from "../../apps/api/src/modules/whatsapp/provider.js";
import { vault } from "../../apps/api/src/modules/whatsapp/crypto.js";
const env = parseEnv({ META_APP_ID: "111", NODE_ENV: "test" });
const input = {
  wabaId: "222",
  phoneNumberId: "333",
  code: "fixture-code",
  coexistence: false,
};
function graph(coexistence = false) {
  const paths: string[] = [],
    bodies: unknown[] = [];
  const provider = new MetaWhatsAppProvider(env, async (url, options) => {
    const address = new URL(String(url));
    expect(address.origin).toBe("https://graph.facebook.com");
    const path = address.pathname.slice(
      ("/" + env.META_GRAPH_API_VERSION).length,
    );
    paths.push(options?.method + " " + path);
    if (options?.body) bodies.push(JSON.parse(String(options.body)));
    if (path === "/oauth/access_token") {
      expect(address.searchParams.get("code")).toBe(input.code);
      return Response.json({ access_token: "fixture" });
    }
    if (path === "/debug_token")
      return Response.json({
        data: {
          app_id: "111",
          is_valid: true,
          expires_at: 0,
          scopes: [
            "whatsapp_business_management",
            "whatsapp_business_messaging",
          ],
          granular_scopes: [
            { scope: "whatsapp_business_management", target_ids: ["222"] },
          ],
        },
      });
    expect(new Headers(options?.headers).get("authorization")).toBe(
      "Bearer fixture",
    );
    if (path === "/222/phone_numbers")
      return Response.json({
        data: [
          {
            id: "333",
            display_phone_number: "fixture",
            status: "CONNECTED",
            is_on_biz_app: coexistence,
            platform_type: "CLOUD_API",
          },
        ],
      });
    if (path === "/222")
      return Response.json({
        whatsapp_business_manager_messaging_limit: "TIER_2K",
      });
    if (path === "/333/messages")
      return Response.json({ messages: [{ id: "wamid.test" }] });
    if (path === "/222/message_templates")
      return Response.json(
        options?.method === "POST"
          ? { id: "1", status: "PENDING" }
          : { data: [] },
      );
    if (path === "/333/smb_app_data")
      return Response.json({ request_id: "sync" });
    return Response.json({ success: true });
  });
  return { provider, paths, bodies };
}
it("fails closed on incomplete live settings and tampered ciphertext", () => {
  expect(() => parseEnv({ WHATSAPP_PROVIDER_MODE: "live" })).toThrow();
  expect(() => parseEnv({ DATA_ENCRYPTION_KEY: "invalid" })).toThrow();
  const box = vault(env.DATA_ENCRYPTION_KEY),
    value = box.seal("credential", "shop");
  expect(box.seal("credential", "shop")).not.toBe(value);
  expect(() => box.open(value + "AB", "shop")).toThrow();
  expect(() =>
    vault(randomBytes(32).toString("hex")).open(value, "shop"),
  ).toThrow();
});
it("uses Graph account, register, subscription, messaging and template contracts with fake transport", async () => {
  const { provider, paths, bodies } = graph();
  const grant = await provider.exchange("owner", input);
  await provider.activate(grant, "123456");
  expect(await provider.details(grant)).toMatchObject({
    healthy: true,
    limit: "TIER_2K",
  });
  expect(await provider.sendText(grant, "123", "Sample")).toBe("wamid.test");
  await provider.sendInteractive(grant, "123", {
    body: "Question",
    buttons: [{ id: "ok", title: "OK" }],
  });
  await provider.sendTemplate(grant, "123", "fixture", "en");
  expect(bodies).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: "text" }),
      expect.objectContaining({ type: "interactive" }),
      expect.objectContaining({ type: "template" }),
    ]),
  );
  expect((await provider.listTemplates(grant)).items).toEqual([]);
  expect(
    (
      await provider.submitTemplate(grant, {
        name: "example",
        category: "UTILITY",
        language: "en",
        components: [{ type: "BODY", text: "Sample" }],
      })
    ).status,
  ).toBe("PENDING");
  await provider.disconnect(grant);
  expect(paths).toEqual(
    expect.arrayContaining([
      "POST /222/subscribed_apps",
      "POST /333/register",
      "DELETE /222/subscribed_apps",
    ]),
  );
});
it("rejects a different account or unowned phone before registration", async () => {
  const { provider, paths } = graph();
  await expect(
    provider.exchange("owner", { ...input, wabaId: "444" }),
  ).rejects.toThrow();
  await expect(
    provider.exchange("owner", { ...input, phoneNumberId: "555" }),
  ).rejects.toThrow();
  expect(paths.some((p) => p.startsWith("POST"))).toBe(false);
});
it("checks eligibility and requests both coexistence syncs without registering again", async () => {
  const { provider, paths, bodies } = graph(true);
  const grant = await provider.exchange("owner", {
    ...input,
    coexistence: true,
    phoneNumberId: undefined,
  });
  await provider.activate(grant);
  expect(paths).not.toContain("POST /333/register");
  expect(bodies.slice(-2)).toEqual(
    ["smb_app_state_sync", "history"].map((sync_type) => ({
      messaging_product: "whatsapp",
      sync_type,
    })),
  );
});
