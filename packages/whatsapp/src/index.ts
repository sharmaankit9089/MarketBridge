import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Settings } from "@mb/config";
import { digest, type Asset } from "@mb/database";

export type Credentials = Asset & { token: string };
export type Grant = Credentials & {
  expiresAt: Date | null;
  coexistence: boolean;
};
export type SignupResult = {
  code: string;
  wabaId: string;
  phoneNumberId?: string;
  coexistence: boolean;
  pin?: string;
};
export type Health = {
  displayPhoneNumber: string;
  quality: string | null;
  limit: string | null;
  healthy: boolean;
};
export * from "./policy.js";
export * from "./campaigns.js";
export type Component = {
  type: string;
  format?: string;
  text?: string;
  buttons?: { type: string; text?: string }[];
  example?: { body_text?: string[][]; header_handle?: string[] };
};
export type Template = {
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  components: Component[];
};
export type TemplateInfo = Omit<Template, "category"> & { category: string } & {
  id: string;
  status: string;
};
type Buttons = { body: string; buttons: Array<{ id: string; title: string }> };
export interface WhatsAppProvider {
  exchange(shopId: string, input: SignupResult): Promise<Grant>;
  activate(grant: Grant, pin?: string): Promise<void>;
  disconnect(credentials: Credentials): Promise<void>;
  details(credentials: Credentials): Promise<Health>;
  messagingLimit(credentials: Credentials): Promise<string | null>;
  sendText(c: Credentials, to: string, body: string): Promise<string>;
  sendInteractive(
    c: Credentials,
    to: string,
    content: Buttons,
  ): Promise<string>;
  sendTemplate(
    c: Credentials,
    to: string,
    name: string,
    language: string,
    components?: object[],
  ): Promise<string>;
  listTemplates(
    c: Credentials,
    after?: string,
  ): Promise<{ items: TemplateInfo[]; after?: string }>;
  submitTemplate(
    c: Credentials,
    template: Template,
  ): Promise<{ id: string; status: string }>;
}
export function mockAssets(shopId: string) {
  const id = BigInt("0x" + digest(shopId).slice(0, 14)).toString();
  return { wabaId: "8" + id, phoneNumberId: "9" + id };
}
export class MockWhatsAppProvider implements WhatsAppProvider {
  async exchange(shopId: string, input: SignupResult) {
    const asset = mockAssets(shopId);
    if (
      input.wabaId !== asset.wabaId ||
      input.phoneNumberId !== asset.phoneNumberId
    )
      throw new Error("Asset mismatch");
    return {
      ...asset,
      token: randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 86400000 * 30),
      coexistence: input.coexistence,
    };
  }
  async activate() {
    return;
  }
  async disconnect() {
    return;
  }
  async messagingLimit() {
    return "MOCK";
  }
  async details(c: Credentials) {
    return {
      displayPhoneNumber: "+91 00000 " + c.phoneNumberId.slice(-5),
      quality: "MOCK",
      limit: await this.messagingLimit(),
      healthy: true,
    };
  }
  async sendText() {
    return "mock." + randomBytes(12).toString("hex");
  }
  async sendInteractive() {
    return this.sendText();
  }
  async sendTemplate() {
    return this.sendText();
  }
  async listTemplates(c: Credentials) {
    const items: TemplateInfo[] = ["APPROVED", "PAUSED", "REJECTED"].map(
      (status, i) => ({
        id: "mock-" + c.wabaId + "-" + i,
        status,
        category: "MARKETING",
        name: ["weekend_offers", "paused_offer", "archived_offer"][i]!,
        language: "en_US",
        components: [
          {
            type: "BODY",
            text: "Hi {{1}}, discover our weekend offers today!",
            example: { body_text: [["Asha"]] },
          },
        ],
      }),
    );
    return { items };
  }
  async submitTemplate() {
    return { id: randomBytes(8).toString("hex"), status: "PENDING" };
  }
}
const phone = z.object({
  id: z.string(),
  display_phone_number: z.string(),
  is_on_biz_app: z.boolean().optional(),
  platform_type: z.string().optional(),
  quality_rating: z.string().optional(),
  status: z.string().optional(),
});
const success = z.object({ success: z.literal(true) });
const templateResult = z.object({ id: z.string(), status: z.string() });
export class MetaWhatsAppProvider implements WhatsAppProvider {
  constructor(
    private env: Settings,
    private transport: typeof fetch = fetch,
  ) {}
  private async call<T>(
    schema: z.ZodType<T>,
    path: string,
    token?: string,
    body?: object,
    method = body ? "POST" : "GET",
  ): Promise<T> {
    const result = await this.transport(
      "https://graph.facebook.com/" +
        this.env.META_GRAPH_API_VERSION +
        "/" +
        path,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!result.ok) throw new Error("Graph request rejected");
    return schema.parse(await result.json());
  }
  private async phones(token: string, wabaId: string) {
    const items: z.infer<typeof phone>[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page: {
        data: z.infer<typeof phone>[];
        paging?: { next?: string; cursors?: { after?: string } };
      } = await this.call(
        z.object({
          data: z.array(phone),
          paging: z
            .object({
              next: z.string().optional(),
              cursors: z.object({ after: z.string().optional() }).optional(),
            })
            .optional(),
        }),
        wabaId +
          "/phone_numbers?fields=id,display_phone_number,quality_rating,is_on_biz_app,platform_type,status&limit=100" +
          (cursor ? "&after=" + encodeURIComponent(cursor) : ""),
        token,
      );
      items.push(...page.data);
      if (!page.paging?.next) return items;
      cursor = page.paging.cursors?.after;
      if (!cursor) break;
    }
    throw new Error("Incomplete phone list");
  }
  async exchange(_shopId: string, input: SignupResult): Promise<Grant> {
    const { META_APP_ID: app, META_APP_SECRET: secret } = this.env;
    if (!app) throw new Error("Missing application");
    const params = new URLSearchParams({
      client_id: app,
      client_secret: secret,
      code: input.code,
    });
    const { access_token: token } = await this.call(
      z.object({ access_token: z.string().min(1) }),
      "oauth/access_token?" + params,
    );
    const { data } = await this.call(
      z.object({
        data: z.object({
          app_id: z.string(),
          is_valid: z.boolean(),
          expires_at: z.number(),
          data_access_expires_at: z.number().optional(),
          scopes: z.array(z.string()),
          granular_scopes: z
            .array(
              z.object({
                scope: z.string(),
                target_ids: z.array(z.string()).optional(),
              }),
            )
            .optional(),
        }),
      }),
      "debug_token?input_token=" + encodeURIComponent(token),
      app + "|" + secret,
    );
    const required = [
      "whatsapp_business_management",
      "whatsapp_business_messaging",
    ];
    if (
      !data.is_valid ||
      data.app_id !== app ||
      required.some((scope) => !data.scopes.includes(scope)) ||
      data.granular_scopes?.some(
        (s) =>
          required.includes(s.scope) &&
          s.target_ids?.length &&
          !s.target_ids.includes(input.wabaId),
      )
    )
      throw new Error("Invalid grant");
    const expiry = Math.min(
      ...[data.expires_at, data.data_access_expires_at ?? 0].filter(
        (x) => x > 0,
      ),
    );
    if (expiry * 1000 <= Date.now()) throw new Error("Expired grant");
    const all = await this.phones(token, input.wabaId);
    const matches = all.filter((p) =>
      input.phoneNumberId ? p.id === input.phoneNumberId : p.is_on_biz_app,
    );
    const selected = matches[0];
    if (
      matches.length !== 1 ||
      !selected ||
      !!selected.is_on_biz_app !== input.coexistence ||
      (input.coexistence && selected.platform_type !== "CLOUD_API")
    )
      throw new Error("Account and phone mismatch");
    return {
      wabaId: input.wabaId,
      phoneNumberId: selected.id,
      token,
      expiresAt: Number.isFinite(expiry) ? new Date(expiry * 1000) : null,
      coexistence: input.coexistence,
    };
  }
  async activate(g: Grant, pin?: string) {
    if (!g.coexistence && !pin) throw new Error("Registration PIN required");
    await this.call(success, g.wabaId + "/subscribed_apps", g.token, {});
    if (g.coexistence) {
      for (const sync_type of ["smb_app_state_sync", "history"]) {
        await this.call(
          z.object({ request_id: z.string().optional() }),
          g.phoneNumberId + "/smb_app_data",
          g.token,
          { messaging_product: "whatsapp", sync_type },
        );
      }
    } else
      await this.call(success, g.phoneNumberId + "/register", g.token, {
        messaging_product: "whatsapp",
        pin,
      });
  }
  async disconnect(c: Credentials) {
    await this.call(
      success,
      c.wabaId + "/subscribed_apps",
      c.token,
      undefined,
      "DELETE",
    );
  }
  async messagingLimit(c: Credentials) {
    const result = await this.call(
      z.object({
        whatsapp_business_manager_messaging_limit: z.string().optional(),
      }),
      c.wabaId + "?fields=whatsapp_business_manager_messaging_limit",
      c.token,
    );
    return result.whatsapp_business_manager_messaging_limit ?? null;
  }
  async details(c: Credentials) {
    const item = (await this.phones(c.token, c.wabaId)).find(
      (p) => p.id === c.phoneNumberId,
    );
    if (!item) throw new Error("Phone unavailable");
    return {
      displayPhoneNumber: item.display_phone_number,
      quality: item.quality_rating ?? null,
      limit: await this.messagingLimit(c).catch(() => null),
      healthy: item.status === "CONNECTED",
    };
  }
  private async send(
    c: Credentials,
    to: string,
    type: string,
    content: object,
  ) {
    const res = await this.call(
      z.object({ messages: z.array(z.object({ id: z.string() })).nonempty() }),
      c.phoneNumberId + "/messages",
      c.token,
      { messaging_product: "whatsapp", to, type, [type]: content },
    );
    return res.messages[0]!.id;
  }
  sendText(c: Credentials, to: string, body: string) {
    return this.send(c, to, "text", { body });
  }
  sendInteractive(c: Credentials, to: string, content: Buttons) {
    return this.send(c, to, "interactive", {
      type: "button",
      body: { text: content.body },
      action: {
        buttons: content.buttons.map((reply) => ({ type: "reply", reply })),
      },
    });
  }
  sendTemplate(
    c: Credentials,
    to: string,
    name: string,
    language: string,
    components: object[] = [],
  ) {
    return this.send(c, to, "template", {
      name,
      language: { code: language },
      ...(components.length ? { components } : {}),
    });
  }
  async listTemplates(c: Credentials, after?: string) {
    const result = await this.call(
      z.object({
        data: z.array(
          templateResult.extend({
            name: z.string(),
            language: z.string(),
            category: z.string(),
            components: z.array(
              z.object({
                type: z.string(),
                format: z.string().optional(),
                text: z.string().optional(),
                buttons: z
                  .array(
                    z.object({ type: z.string(), text: z.string().optional() }),
                  )
                  .optional(),
                example: z
                  .object({
                    body_text: z.array(z.array(z.string())).optional(),
                    header_handle: z.array(z.string()).optional(),
                  })
                  .optional(),
              }),
            ),
          }),
        ),
        paging: z
          .object({
            next: z.string().optional(),
            cursors: z.object({ after: z.string().optional() }).optional(),
          })
          .optional(),
      }),
      c.wabaId +
        "/message_templates?fields=id,name,status,language,category,components" +
        (after ? "&after=" + encodeURIComponent(after) : ""),
      c.token,
    );
    return {
      items: result.data,
      after: result.paging?.next ? result.paging.cursors?.after : undefined,
    };
  }
  submitTemplate(c: Credentials, template: Template) {
    return this.call(
      templateResult,
      c.wabaId + "/message_templates",
      c.token,
      template,
    );
  }
}
