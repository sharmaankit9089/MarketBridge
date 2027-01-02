import { limits } from "@mb/billing";
import { randomUUID } from "node:crypto";
import {
  digest,
  type Accounts,
  type CampaignInput,
  type Campaign,
  type Price,
  type Transaction,
} from "@mb/database";
import { eligible, fingerprint, personalize, metrics } from "@mb/whatsapp";
import { preview } from "@mb/shared";
import type { Settings } from "@mb/config";
import { HttpError } from "../../error.js";
import { entitlements, requireCampaignAccess } from "../shops/entitlements.js";

const conflict = (message = "Campaign changed or request key reused") =>
  new HttpError(409, "CAMPAIGN_CONFLICT", message);
export async function campaignService(
  db: Accounts,
  env: Settings,
  shopId: string,
  actorId: string,
) {
  await requireCampaignAccess(
    db,
    actorId,
    shopId,
    entitlements(env.NODE_ENV, env.PAYMENT_PROVIDER_MODE),
  );
  async function get(_id: string) {
    const row = await db.campaigns.findOne({ shopId, _id });
    if (!row) throw new HttpError(404, "NOT_FOUND", "Campaign unavailable");
    return row;
  }
  async function resolve(input: CampaignInput, runAt: Date) {
    const account = await db.whatsapp.findOne({
      shopId,
      status: "connected",
      mode: env.WHATSAPP_PROVIDER_MODE,
    });
    if (!account || (account.expiresAt && account.expiresAt <= runAt))
      throw conflict("Connect a valid WhatsApp account");
    const t = await db.templates.findOne({
      _id: input.templateId,
      shopId,
      wabaId: account.wabaId,
      mode: account.mode,
    });
    if (
      !t ||
      !eligible(t) ||
      input.values.length !== t.examples.length ||
      (t.header === "NONE") === !!input.mediaId
    )
      throw conflict(
        "Sync an approved marketing template and supply its variables and media",
      );
    const { ids, tag } = input.audience;
    const filter = {
      shopId,
      ...(ids ? { _id: { $in: ids } } : {}),
      ...(tag ? { tags: tag } : {}),
    };
    const selected = await db.customers.countDocuments(filter);
    const customers = await db.customers
      .find(
        {
          ...filter,
          marketingConsent: true,
          consentStatus: "subscribed",
          consentWaba: account.wabaId,
        },
        { projection: { _id: 1, name: 1 } },
      )
      .sort({ _id: 1 })
      .limit(10001)
      .toArray();
    const shop = await db.shops.findOne({ _id: shopId });
    if (
      !shop ||
      customers.length >
        (limits(shop, env.PAYMENT_PROVIDER_MODE)?.customerLimit ?? 10000)
    )
      throw conflict("Plan audience limit exceeded");
    if (customers.length > 10000)
      throw conflict("Narrow your audience to 10,000 eligible customers");
    const price: Price = {
      channel: "whatsapp",
      recipientCountry: env.CAMPAIGN_PRICE_COUNTRY,
      messageCategory: "MARKETING",
      rate: env.WA_MARKETING_UNIT_COST,
      currency: env.WA_COST_CURRENCY,
      effectiveFrom: new Date(env.CAMPAIGN_PRICE_EFFECTIVE_FROM ?? 0),
      source: env.CAMPAIGN_PRICE_SOURCE,
    };
    if (price.effectiveFrom > runAt) price.rate = null;
    const estimate =
      price.rate === null
        ? null
        : (Math.round(price.rate * 1e6) * customers.length) / 1e6;
    return {
      customers,
      summary: {
        eligible: customers.length,
        selected,
        price,
        estimate,
        accountId: account._id,
        templateName: t.name,
        fingerprint: fingerprint(t),
      },
      samples: customers
        .slice(0, 3)
        .map((c) => preview(t.body, personalize(input, c))),
    };
  }
  async function save(
    input: CampaignInput,
    key: string,
    when?: string,
    draft = false,
    previous?: Campaign,
  ) {
    const requestHash = digest(
      JSON.stringify([actorId, input, when, draft, previous?._id]),
    );
    const keyHash = digest(key);
    const existing = async () =>
      db.campaigns.findOne({
        shopId,
        ...(previous ? { launchKey: keyHash } : { requestKey: keyHash }),
      });
    const replay = (row: Campaign) => {
      if ((previous ? row.launchHash : row.requestHash) !== requestHash)
        throw conflict();
      return row;
    };
    const prior = await existing();
    if (prior) return replay(prior);
    if (previous && previous.status !== "DRAFT") throw conflict();
    const now = new Date(),
      runAt = when ? new Date(when) : now;
    if (runAt < now) throw conflict("Choose a future time");
    const { customers, summary } = await resolve(input, runAt);
    if (
      !draft &&
      (!customers.length ||
        (env.WHATSAPP_PROVIDER_MODE === "live" &&
          env.ALLOW_LIVE_CAMPAIGNS !== "true"))
    )
      throw conflict("Check campaign permissions and eligible customers");
    const campaign: Campaign = {
      ...input,
      ...summary,
      deliveryMode: env.WHATSAPP_PROVIDER_MODE,
      shopId,
      actorId,
      _id: previous?._id ?? randomUUID(),
      createdAt: previous?.createdAt ?? now,
      runAt,
      status: draft ? "DRAFT" : when ? "SCHEDULED" : "QUEUED",
      requestKey: previous?.requestKey ?? keyHash,
      requestHash: previous?.requestHash ?? requestHash,
      ...(!draft ? { launchKey: keyHash, launchHash: requestHash } : {}),
    };
    async function persist(session: Transaction) {
      if (previous) {
        if (
          !(
            await db.campaigns.replaceOne(
              { shopId, _id: previous._id, status: "DRAFT" },
              campaign,
              { session },
            )
          ).matchedCount
        )
          throw conflict();
      } else await db.campaigns.insertOne(campaign, { session });
      const priceId = digest(shopId + JSON.stringify(summary.price));
      await db.prices.updateOne(
        { _id: priceId, shopId },
        { $setOnInsert: summary.price },
        { upsert: true, session },
      );
      if (!draft) {
        const filter = {
          shopId,
          _id: shopId + "-" + runAt.toISOString().slice(0, 10),
        };
        const q = await db.quotas.findOne(filter, { session });
        const micros = Math.round((summary.estimate ?? 0) * 1e6);
        if (
          (q?.count ?? 0) + customers.length > env.CAMPAIGN_DAILY_LIMIT ||
          (env.CAMPAIGN_DAILY_BUDGET !== null &&
            (summary.estimate === null ||
              (q?.micros ?? 0) + micros > env.CAMPAIGN_DAILY_BUDGET * 1e6))
        )
          throw conflict("Daily quota or budget exceeded, or pricing missing");
        await db.quotas.updateOne(
          filter,
          { $inc: { count: customers.length, micros } },
          { session, upsert: true },
        );
        await db.recipients.insertMany(
          customers.map((c, i) => ({
            _id: digest(campaign._id + c._id),
            shopId,
            campaignId: campaign._id,
            customerId: c._id,
            batch: Math.floor(
              i /
                Math.min(
                  50,
                  env.CAMPAIGN_GLOBAL_PER_SECOND,
                  env.CAMPAIGN_SHOP_PER_SECOND,
                ),
            ),
            status: "PENDING" as const,
            attempts: 0,
            nextAt: runAt,
            updatedAt: now,
          })),
          { session },
        );
      }
      await db.record(
        session,
        shopId,
        actorId,
        draft ? "campaign.draft" : "campaign.launch",
        campaign._id,
      );
    }
    try {
      await db.transaction(persist);
    } catch (e) {
      const duplicate = await existing();
      if (duplicate) return replay(duplicate);
      throw e;
    }
    return campaign;
  }
  async function cancel(id: string) {
    await db.transaction(async (session) => {
      const r = await db.campaigns.updateOne(
        {
          _id: id,
          shopId,
          status: { $in: ["DRAFT", "SCHEDULED", "QUEUED", "PROCESSING"] },
        },
        { $set: { status: "CANCELLED", finishedAt: new Date() } },
        { session },
      );
      if (!r.matchedCount) throw conflict();
      await db.recipients.updateMany(
        { shopId, campaignId: id, status: "PENDING" },
        { $set: { status: "CANCELLED", updatedAt: new Date() } },
        { session },
      );
      await db.record(session, shopId, actorId, "campaign.cancel", id);
    });
    return get(id);
  }
  return {
    get,
    save,
    cancel,
    estimate: async (input: CampaignInput, when?: string) => {
      const { summary, samples } = await resolve(
        input,
        when ? new Date(when) : new Date(),
      );
      return { ...summary, samples };
    },
    list: (page: number) =>
      db.campaigns
        .find({ shopId }, { projection: { "audience.ids": 0 } })
        .sort({ createdAt: -1 })
        .skip((page - 1) * 25)
        .limit(25)
        .toArray(),
    recipients: (id: string, page: number) =>
      db.recipients
        .find({ shopId, campaignId: id })
        .sort({ _id: 1 })
        .skip((page - 1) * 50)
        .limit(50)
        .toArray(),
    analytics: async (c: Campaign) => ({
      ...(await metrics(
        db,
        shopId,
        c._id,
        c.status === "DRAFT" ? 0 : c.eligible,
      )),
      status: c.status,
      selected: c.selected,
      eligible: c.eligible,
      estimate: c.estimate,
    }),
  };
}
