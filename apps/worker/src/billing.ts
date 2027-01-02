import { Queue, Worker } from "bullmq";
import { accounts, type connect } from "@mb/database";
import { reconcile } from "@mb/billing";
import { logger, type Settings } from "@mb/config";
type Job = { shopId: string; subscriptionId: string; eventId?: string };
export async function startBilling(
  connection: Awaited<ReturnType<typeof connect>>,
  env: Settings,
  prefix = "marketbridge",
) {
  const db = accounts(connection.mongo),
    mode = env.PAYMENT_PROVIDER_MODE,
    options = { connection: connection.redis },
    log = logger(env, "billing");
  await db.initBilling();
  const hooks = new Queue<Job>(prefix + "-payment-webhooks", options);
  const periodic = new Queue<Job>(prefix + "-billing-reconciliation", options);
  const workers = [hooks, periodic].map(
    (queue) =>
      new Worker<Job>(
        queue.name,
        async ({ data }) => {
          const { shopId, subscriptionId, eventId } = data;
          try {
            await reconcile(db, env, shopId, subscriptionId, eventId, !eventId);
          } catch {
            await db.subscriptions.updateOne(
              { _id: subscriptionId, mode, shopId },
              { $set: { syncError: true } },
            );
            throw new Error("Billing reconciliation deferred");
          }
        },
        { ...options, concurrency: 2 },
      ),
  );
  for (const w of workers)
    w.on("error", () => log.warn("Billing worker unavailable"));
  for (const q of [hooks, periodic])
    q.on("error", () => log.warn("Billing queue unavailable"));
  const opts = {
    attempts: 4,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: true,
    removeOnFail: true,
  };
  async function scan() {
    try {
      const events = await db.billingEvents
        .find({ mode, processed: false })
        .sort({ createdAt: 1 })
        .limit(200)
        .toArray();
      for (const e of events)
        await hooks.add(
          "event",
          {
            shopId: e.shopId,
            subscriptionId: e.subscriptionId,
            eventId: e._id,
          },
          { ...opts, jobId: e.shopId + "-" + e._id },
        );
      const due = await db.subscriptions
        .find({
          mode,
          open: true,
          providerId: { $exists: true },
          checkedAt: { $lte: new Date(Date.now() - 15 * 60000) },
        })
        .sort({ checkedAt: 1 })
        .limit(50)
        .toArray();
      for (const s of due)
        await periodic.add(
          "refresh",
          { shopId: s.shopId, subscriptionId: s._id },
          { ...opts, jobId: s.shopId + "-" + s._id },
        );
    } catch {
      log.warn("Billing scan deferred");
    }
  }
  let running: Promise<void> | undefined;
  const tick = () => {
    running ??= scan().finally(() => {
      running = undefined;
    });
  };
  tick();
  const timer = setInterval(tick, 3000);
  return async () => {
    clearInterval(timer);
    await running;
    await Promise.all(workers.map((w) => w.close()));
    await Promise.all([hooks.close(), periodic.close()]);
  };
}
