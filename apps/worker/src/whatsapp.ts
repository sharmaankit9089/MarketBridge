import { deliverReplies } from "./replies.js";
import { finish } from "@mb/whatsapp";
import { acquire } from "./customers.js";
import { Worker, Queue, UnrecoverableError } from "bullmq";
import { randomUUID } from "node:crypto";
import {
  accounts,
  digest,
  type connect,
  type Accounts,
  type DeliveryState,
} from "@mb/database";
import { logger, type Settings } from "@mb/config";

const rank: Record<DeliveryState, number> = {
  sent: 1,
  failed: 2,
  delivered: 3,
  read: 4,
};
export async function processWebhook(
  db: Accounts,
  shopId: string,
  id: string,
  key: string,
) {
  let campaign: string | undefined;
  await db.transaction(async (session) => {
    const event = await db.events.findOne(
      { _id: id, shopId, state: "pending" },
      { session },
    );
    if (!event) return;
    const account = await db.whatsapp.findOne(
      { _id: event.connectionId!, shopId },
      { session },
    );
    if (
      !account ||
      (event.kind === "revoked" && account.revision !== event.revision)
    ) {
      await db.events.updateOne(
        { _id: id, shopId },
        { $set: { state: "stale", processedAt: new Date() } },
        { session },
      );
      return;
    }
    if (
      event.kind === "message" &&
      account.status === "connected" &&
      (!account.expiresAt || account.expiresAt > new Date())
    )
      await acquire(db, session, event, shopId, key, account.wabaId);
    if (event.delivery && event.messageKey) {
      const _id = digest(shopId + ":" + event.messageKey);
      const current = await db.receipts.findOne({ _id, shopId }, { session });
      const delivery =
        current && rank[current.delivery] > rank[event.delivery]
          ? current.delivery
          : event.delivery;
      const recipient = await db.recipients.findOneAndUpdate(
        { shopId, messageKey: event.messageKey },
        {
          $set: {
            status: delivery.toUpperCase() as
              "SENT" | "DELIVERED" | "READ" | "FAILED",
            updatedAt: new Date(),
          },
        },
        { session },
      );
      campaign = recipient?.campaignId;
      if (!current || rank[current.delivery] < rank[event.delivery])
        await db.receipts.updateOne(
          { _id, shopId },
          { $set: { delivery: event.delivery, occurredAt: event.occurredAt } },
          { upsert: true, session },
        );
    }
    if (event.kind === "revoked") {
      await db.whatsapp.updateOne(
        { _id: account._id, shopId },
        {
          $set: {
            status: "attention",
            encryptedToken: "",
            checkedAt: new Date(),
            revision: randomUUID(),
          },
        },
        { session },
      );
      await db.shops.updateOne(
        { _id: shopId },
        { $set: { integrationStatus: "disconnected", updatedAt: new Date() } },
        { session },
      );
    }
    await db.events.updateOne(
      { _id: id, shopId, state: "pending" },
      {
        $set: { state: "processed", processedAt: new Date() },
        ...(event.kind === "message"
          ? { $unset: { encryptedPayload: "" as const } }
          : {}),
      },
      { session },
    );
    await db.record(
      session,
      shopId,
      "whatsapp",
      "whatsapp.webhook." + event.kind,
      id,
      event.kind === "revoked"
        ? "WhatsApp authorization changed. Reconnect your account."
        : undefined,
    );
  });
  if (campaign) await finish(db, shopId, campaign);
}
export async function startWhatsApp(
  db: Awaited<ReturnType<typeof connect>>,
  env: Settings,
  name = "marketbridge-whatsapp",
) {
  const store = accounts(db.mongo),
    log = logger(env, "whatsapp");
  await store.initWhatsApp();
  await store.initCustomers();
  const connection = db.redis;
  const queue = new Queue(name, { connection });
  queue.on("error", () => log.error("Webhook queue unavailable"));
  const worker = new Worker<{ id: string; shopId: string }>(
    name,
    async (job) => {
      const { shopId, id } = job.data;
      try {
        await processWebhook(store, shopId, id, env.DATA_ENCRYPTION_KEY);
      } catch {
        if (job.attemptsMade >= 4) {
          await store.events.updateOne(
            { _id: id, shopId, state: "pending" },
            { $set: { state: "failed" } },
          );
          throw new UnrecoverableError("Webhook processing failed");
        }
        throw new Error("Retry webhook");
      }
    },
    { connection, concurrency: env.WHATSAPP_WORKER_CONCURRENCY },
  );
  worker.on("error", () => log.error("Webhook worker error"));
  let scanning = false;
  async function scan() {
    if (scanning) return;
    scanning = true;
    try {
      const pending = await store.events
        .find({ state: "pending" }, { projection: { _id: 1, shopId: 1 } })
        .sort({ receivedAt: 1 })
        .limit(200)
        .toArray();
      if (pending.length)
        await queue.addBulk(
          pending.map((e) => ({
            name: "process",
            data: { id: e._id, shopId: e.shopId },
            opts: {
              jobId: e.shopId + "-" + e._id,
              attempts: 5,
              backoff: { type: "exponential", delay: 1000 },
              removeOnComplete: true,
              removeOnFail: true,
            },
          })),
        );
      await deliverReplies(store, env);
      const expired = await store.whatsapp
        .find(
          {
            status: "connected",
            expiresAt: { $type: "date", $lte: new Date() },
          },
          { projection: { shopId: 1, revision: 1 } },
        )
        .limit(50)
        .toArray();
      for (const row of expired)
        await store.transaction(async (session) => {
          const result = await store.whatsapp.updateOne(
            {
              _id: row._id,
              shopId: row.shopId,
              revision: row.revision,
              status: "connected",
            },
            {
              $set: {
                status: "attention",
                encryptedToken: "",
                revision: randomUUID(),
              },
            },
            { session },
          );
          if (!result.modifiedCount) return;
          await store.shops.updateOne(
            { _id: row.shopId },
            {
              $set: {
                integrationStatus: "disconnected",
                updatedAt: new Date(),
              },
            },
            { session },
          );
          await store.record(
            session,
            row.shopId,
            "whatsapp",
            "whatsapp.expired",
            row._id,
            "WhatsApp authorization expired. Reconnect your account.",
          );
        });
    } catch {
      log.warn("Webhook scan deferred");
    } finally {
      scanning = false;
    }
  }
  await worker.waitUntilReady();
  const timer = setInterval(scan, 1500);
  await scan();
  return async () => {
    clearInterval(timer);
    await worker.close();
    await queue.close();
  };
}
