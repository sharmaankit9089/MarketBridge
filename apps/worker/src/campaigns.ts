import { allowed as permits, limits } from "@mb/billing";
import { Queue, Worker } from "bullmq";
import { randomUUID } from "node:crypto";
import {
  accounts,
  digest,
  type connect,
  type Recipient,
  type Accounts,
  type RecipientState,
} from "@mb/database";
import {
  credentials,
  messagePolicy,
  MockWhatsAppProvider,
  MetaWhatsAppProvider,
  personalize,
  fingerprint,
  finish,
  RetryableRejection,
  DefiniteRejection,
  type WhatsAppProvider,
} from "@mb/whatsapp";
import { logger, type Settings } from "@mb/config";

type Task = { shopId: string; campaignId: string; batch?: number };
const opts = {
  attempts: 4,
  backoff: { type: "exponential", delay: 1000 },
  removeOnComplete: true,
  removeOnFail: 100,
};
const throttle = `local n=tonumber(ARGV[1])
for i,k in ipairs(KEYS) do if tonumber(redis.call('get',k) or '0')+n>tonumber(ARGV[i+1]) then return 0 end end
for _,k in ipairs(KEYS) do redis.call('incrby',k,n) redis.call('expire',k,3) end
return 1`;
export async function startCampaigns(
  connection: Awaited<ReturnType<typeof connect>>,
  env: Settings,
  prefix = "marketbridge",
  provider: WhatsAppProvider = env.WHATSAPP_PROVIDER_MODE === "mock"
    ? new MockWhatsAppProvider()
    : new MetaWhatsAppProvider(env),
) {
  const db = accounts(connection.mongo),
    redis = connection.redis,
    log = logger(env, "campaigns");
  await db.initCampaigns();
  const orchestration = new Queue<Task>(
    prefix + "-whatsapp-campaign-orchestration",
    { connection: redis },
  );
  const delivery = new Queue<Task>(prefix + "-whatsapp-message-delivery", {
    connection: redis,
  });
  const orchestrator = new Worker<Task>(
    orchestration.name,
    async ({ data }) => {
      const { shopId, campaignId } = data;
      const c = await db.campaigns.findOneAndUpdate(
        {
          _id: campaignId,
          shopId,
          status: { $in: ["QUEUED", "PROCESSING", "SCHEDULED"] },
          runAt: { $lte: new Date() },
        },
        { $set: { status: "PROCESSING" } },
      );
      if (!c) return;
      const scope = { shopId, campaignId };
      await db.recipients.updateMany(
        {
          ...scope,
          status: "PROCESSING",
          updatedAt: { $lt: new Date(Date.now() - 120000) },
        },
        { $set: { status: "UNKNOWN", reason: "Interrupted after claim" } },
      );
      const batches = await db.recipients.distinct("batch", {
        ...scope,
        status: "PENDING",
        nextAt: { $lte: new Date() },
      });
      if (!batches.length) {
        await finish(db, shopId, campaignId);
        return;
      }
      await delivery.addBulk(
        batches.slice(0, 200).map((batch) => ({
          name: "deliver",
          data: { ...scope, batch },
          opts: {
            ...opts,
            jobId: shopId + "-" + campaignId + "-" + batch,
            removeOnFail: true,
          },
        })),
      );
    },
    { connection: redis, concurrency: 2 },
  );
  const sender = new Worker<Task>(
    delivery.name,
    async ({ data }) => {
      const { shopId, campaignId, batch } = data;
      const scope = { shopId, campaignId, batch };
      const pending = await db.recipients
        .find({ ...scope, status: "PENDING", nextAt: { $lte: new Date() } })
        .limit(
          Math.min(
            50,
            env.CAMPAIGN_GLOBAL_PER_SECOND,
            env.CAMPAIGN_SHOP_PER_SECOND,
          ),
        )
        .toArray();
      if (!pending.length) return;
      const second = Math.floor(Date.now() / 1000);
      if (
        !(await redis.eval(
          throttle,
          2,
          prefix + "-global-" + second,
          prefix + "-" + shopId + "-" + second,
          pending.length,
          env.CAMPAIGN_GLOBAL_PER_SECOND,
          env.CAMPAIGN_SHOP_PER_SECOND,
        ))
      )
        return;
      const claim = randomUUID();
      await db.recipients.updateMany(
        {
          ...scope,
          status: "PENDING",
          _id: { $in: pending.map((r) => r._id) },
        },
        {
          $set: { claim, status: "PROCESSING", updatedAt: new Date() },
          $inc: { attempts: 1 },
        },
      );
      const rows = await db.recipients
        .find({ ...scope, claim, status: "PROCESSING" })
        .toArray();
      if (!rows.length) return;
      await deliver(db, env, rows, provider);
    },
    { connection: redis, concurrency: env.CAMPAIGN_CONCURRENCY },
  );
  for (const q of [orchestration, delivery])
    q.on("error", () => log.warn("Campaign queue unavailable"));
  for (const w of [orchestrator, sender])
    w.on("error", () => log.warn("Campaign worker unavailable"));
  let scanning = false;
  async function scan() {
    if (scanning) return;
    scanning = true;
    try {
      const due = await db.campaigns
        .find(
          {
            status: { $in: ["QUEUED", "SCHEDULED", "PROCESSING"] },
            runAt: { $lte: new Date() },
          },
          { projection: { shopId: 1 } },
        )
        .toArray();
      if (due.length)
        await orchestration.addBulk(
          due.map((c) => ({
            name: "dispatch",
            data: { shopId: c.shopId, campaignId: c._id },
            opts: {
              ...opts,
              jobId: c.shopId + "-" + c._id,
              removeOnFail: true,
            },
          })),
        );
    } catch {
      log.warn("Campaign reconciliation deferred");
    } finally {
      scanning = false;
    }
  }
  await scan();
  const timer = setInterval(scan, 1000);
  return async () => {
    clearInterval(timer);
    await orchestrator.close();
    await sender.close();
    await Promise.all([orchestration.close(), delivery.close()]);
  };
}

async function deliver(
  db: Accounts,
  env: Settings,
  rows: Recipient[],
  provider: WhatsAppProvider,
) {
  const { shopId, campaignId, claim } = rows[0]!;
  const c = await db.campaigns.findOne({ _id: campaignId, shopId });
  const scope = { shopId, campaignId, claim, status: "PROCESSING" as const };
  if (!c || c.status !== "PROCESSING") {
    await db.recipients.updateMany(scope, { $set: { status: "CANCELLED" } });
    return;
  }
  const [member, user, a, t, customers] = await Promise.all([
    db.membership(shopId, c.actorId),
    db.users.findOne({ _id: c.actorId, status: "active" }),
    db.whatsapp.findOne({ _id: c.accountId, shopId }),
    db.templates.findOne({ shopId, _id: c.templateId }),
    db.customers
      .find({ shopId, _id: { $in: rows.map((r) => r.customerId) } })
      .toArray(),
  ]);
  const allowed =
    user &&
    member &&
    member.shop.status === "active" &&
    (member.role === "SHOP_OWNER" ||
      member.permissions.includes("campaigns")) &&
    permits(member.shop, "campaigns", env) &&
    c.eligible <=
      (limits(member.shop, env.PAYMENT_PROVIDER_MODE)?.customerLimit ?? 10000);
  const lookup = new Map(customers.map((customer) => [customer._id, customer]));
  const updates = await Promise.all(
    rows.map(async (row) => {
      const customer = lookup.get(row.customerId);
      const update = (
        status: RecipientState,
        extra: Partial<Recipient> = {},
      ) => ({
        updateOne: {
          filter: { ...scope, _id: row._id },
          update: { $set: { status, updatedAt: new Date(), ...extra } },
        },
      });
      if (
        !allowed ||
        !customer ||
        !a ||
        a.mode !== env.WHATSAPP_PROVIDER_MODE ||
        (c.deliveryMode ?? "mock") !== a.mode ||
        (a.mode === "live" && env.ALLOW_LIVE_CAMPAIGNS !== "true") ||
        !t ||
        fingerprint(t) !== c.fingerprint ||
        !messagePolicy(customer, a, env, t).allowed ||
        (c.audience.tag && !customer.tags.includes(c.audience.tag))
      )
        return update("SKIPPED", { reason: "Eligibility changed" });
      const components: object[] = [];
      if (t.header !== "NONE") {
        const type = t.header.toLowerCase();
        components.push({
          type: "header",
          parameters: [{ type, [type]: { id: c.mediaId } }],
        });
      }
      if (c.values.length)
        components.push({
          type: "body",
          parameters: personalize(c, customer).map((text) => ({
            type: "text",
            text,
          })),
        });
      try {
        const providerId = await provider.sendTemplate(
          credentials(a, env.DATA_ENCRYPTION_KEY),
          customer.phone ?? customer.whatsappUserId,
          t.name,
          t.language,
          components,
        );
        return update("ACCEPTED", {
          providerId,
          messageKey: digest(providerId),
        });
      } catch (error) {
        if (error instanceof RetryableRejection && row.attempts < 4)
          return update("PENDING", {
            nextAt: new Date(Date.now() + 1000 * 2 ** (row.attempts - 1)),
          });
        if (
          error instanceof DefiniteRejection ||
          error instanceof RetryableRejection
        )
          return update("FAILED", { reason: "Provider rejected delivery" });
        return update("UNKNOWN", { reason: "Unconfirmed provider outcome" });
      }
    }),
  );
  await db.recipients.bulkWrite(updates, { ordered: false });
  await finish(db, shopId, campaignId);
}
