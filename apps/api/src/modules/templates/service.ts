import { randomUUID } from "node:crypto";
import {
  type Accounts,
  type MessageTemplate,
  type TemplateContent,
} from "@mb/database";
import { type Settings } from "@mb/config";
import { templateDraft } from "@mb/shared";
import {
  credentials,
  eligible,
  MetaWhatsAppProvider,
  MockWhatsAppProvider,
  type Template,
  type TemplateInfo,
  type WhatsAppProvider,
} from "@mb/whatsapp";
import { HttpError } from "../../error.js";
import { entitlements } from "../shops/entitlements.js";

const denied = () => new HttpError(403, "FORBIDDEN", "Template access denied");
const conflict = () =>
  new HttpError(
    409,
    "TEMPLATE_CONFLICT",
    "Refresh templates and check the name, language and approval status",
  );
const unavailable = () =>
  new HttpError(
    502,
    "PROVIDER_ERROR",
    "Could not confirm the provider response. Sync before retrying.",
  );
export function submission(d: TemplateContent): Template {
  const components: Template["components"] = [];
  if (d.header !== "NONE")
    components.push({
      type: "HEADER",
      format: d.header,
      example: { header_handle: [d.mediaHandle] },
    });
  components.push({
    type: "BODY",
    text: d.body,
    ...(d.examples.length ? { example: { body_text: [d.examples] } } : {}),
  });
  if (d.footer) components.push({ type: "FOOTER", text: d.footer });
  if (d.buttons.length)
    components.push({
      type: "BUTTONS",
      buttons: d.buttons.map((text) => ({ type: "QUICK_REPLY", text })),
    });
  return {
    name: d.name,
    language: d.language,
    category: "MARKETING",
    components,
  };
}
function normalize(item: TemplateInfo) {
  const component = (type: string) =>
    item.components.find((c) => c.type === type);
  const body = component("BODY"),
    header = component("HEADER"),
    buttons = component("BUTTONS")?.buttons ?? [];
  const format = header?.format;
  const content: TemplateContent = {
    name: item.name,
    language: item.language,
    body: body?.text ?? "",
    examples: body?.example?.body_text?.[0] ?? [],
    footer: component("FOOTER")?.text ?? "",
    header:
      format === "IMAGE" || format === "DOCUMENT" || format === "VIDEO"
        ? format
        : "NONE",
    mediaHandle: "",
    buttons: buttons.map((b) => b.text ?? b.type),
  };
  const supported =
    (!header || content.header !== "NONE") &&
    buttons.every((b) => b.type === "QUICK_REPLY") &&
    item.components.every((c) =>
      ["HEADER", "BODY", "FOOTER", "BUTTONS"].includes(c.type),
    ) &&
    templateDraft.safeParse({
      ...content,
      mediaHandle: header ? "provider" : "",
    }).success;
  return {
    ...content,
    category: item.category,
    status: item.status,
    providerId: item.id,
    supported,
  };
}
export async function templates(
  db: Accounts,
  env: Settings,
  shopId: string,
  userId: string,
  provider: WhatsAppProvider = env.WHATSAPP_PROVIDER_MODE === "mock"
    ? new MockWhatsAppProvider()
    : new MetaWhatsAppProvider(env),
) {
  const member = await db.membership(shopId, userId);
  if (
    !member ||
    !entitlements(env.NODE_ENV, env.PAYMENT_PROVIDER_MODE).permits(
      member.shop,
      "templates",
    ) ||
    (member.role !== "SHOP_OWNER" && !member.permissions.includes("templates"))
  )
    throw denied();
  const account = await db.whatsapp.findOne({
    shopId,
    status: "connected",
    mode: env.WHATSAPP_PROVIDER_MODE,
  });
  if (!account || (account.expiresAt && account.expiresAt <= new Date()))
    throw new HttpError(
      409,
      "NOT_CONNECTED",
      "Connect WhatsApp to manage templates",
    );
  const { wabaId, mode } = account,
    scope = { shopId, wabaId, mode },
    auth = credentials(account, env.DATA_ENCRYPTION_KEY);
  async function list() {
    const rows = await db.templates
      .find(scope)
      .sort({ updatedAt: -1, name: 1 })
      .toArray();
    return {
      mode,
      rows: rows.map((t) => ({
        _id: t._id,
        name: t.name,
        language: t.language,
        category: t.category,
        status: t.status,
        body: t.body,
        examples: t.examples,
        header: t.header,
        buttons: t.buttons,
        footer: t.footer,
        eligible: eligible(t),
        selected: !!t.selected && eligible(t),
      })),
    };
  }
  async function draft(content: TemplateContent) {
    const _id = randomUUID();
    try {
      await db.transaction(async (session) => {
        await db.templates.insertOne(
          {
            ...scope,
            ...content,
            _id,
            category: "MARKETING",
            supported: true,
            status: "DRAFT",
            updatedAt: new Date(),
          },
          { session },
        );
        await db.record(session, shopId, userId, "template.draft", _id);
      });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw conflict();
      throw e;
    }
    return list();
  }
  async function sync() {
    const items: TemplateInfo[] = [];
    let after: string | undefined;
    const seen = new Set<string>();
    try {
      do {
        const page = await provider.listTemplates(auth, after);
        items.push(...page.items);
        after = page.after;
        if (after && (seen.has(after) || seen.size >= 99)) throw unavailable();
        if (after) seen.add(after);
      } while (after);
    } catch {
      throw unavailable();
    }
    const updatedAt = new Date();
    await db.transaction(async (session) => {
      if (mode === "live")
        await db.templates.updateMany(
          { ...scope, providerId: { $exists: true } },
          { $set: { status: "UNAVAILABLE" } },
          { session },
        );
      for (const item of items) {
        const data = normalize(item);
        await db.templates.updateOne(
          { ...scope, name: item.name, language: item.language },
          {
            $set: {
              ...data,
              updatedAt,
              syncedAt: updatedAt,
              ...(item.status !== "APPROVED" ||
              !data.supported ||
              item.category !== "MARKETING"
                ? { selected: false }
                : {}),
            },
            $setOnInsert: { _id: randomUUID() },
          },
          { session, upsert: true },
        );
      }
      await db.templates.updateMany(
        { ...scope, status: "UNAVAILABLE" },
        { $set: { selected: false } },
        { session },
      );
      await db.record(session, shopId, userId, "template.sync");
    });
    return list();
  }
  async function submit(_id: string) {
    if (mode === "live" && env.WA_LIVE_TEMPLATE_SUBMISSION !== "true")
      throw denied();
    const draft = await db.templates.findOneAndUpdate(
      { ...scope, _id, status: "DRAFT" },
      { $set: { status: "SUBMITTING", updatedAt: new Date() } },
    );
    if (!draft) throw conflict();
    try {
      const result = await provider.submitTemplate(auth, submission(draft));
      await db.transaction(async (session) => {
        const saved = await db.templates.updateOne(
          { ...scope, _id, status: "SUBMITTING" },
          {
            $set: {
              providerId: result.id,
              status: result.status,
              updatedAt: new Date(),
            },
          },
          { session },
        );
        if (!saved.matchedCount) throw conflict();
        await db.record(session, shopId, userId, "template.submit", _id);
      });
    } catch {
      await db.templates.updateOne(
        { ...scope, _id, status: "SUBMITTING" },
        { $set: { status: "UNCONFIRMED" } },
      );
      throw unavailable();
    }
    return list();
  }
  async function select(_id: string) {
    await db.transaction(async (session) => {
      const row: MessageTemplate | null = await db.templates.findOne(
        { ...scope, _id },
        { session },
      );
      if (!row || !eligible(row)) throw conflict();
      await db.templates.updateMany(
        { ...scope, selected: true },
        { $set: { selected: false } },
        { session },
      );
      await db.templates.updateOne(
        { ...scope, _id },
        { $set: { selected: true } },
        { session },
      );
      await db.record(session, shopId, userId, "template.select", _id);
    });
    return list();
  }
  return { list, draft, submit, sync, select };
}
