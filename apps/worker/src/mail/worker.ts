import { Queue, Worker, UnrecoverableError } from "bullmq";
import { randomBytes } from "node:crypto";
import { accounts, digest, type connect } from "@mb/database";
import { logger, type Settings } from "@mb/config";
import {
  type EmailProvider,
  BrevoEmailProvider,
  MockEmailProvider,
  DeliveryError,
  render,
} from "./providers.js";

type Db = Awaited<ReturnType<typeof connect>>;
export async function startMail(
  db: Db,
  env: Settings,
  queueName = "marketbridge-email",
  provider: EmailProvider = env.EMAIL_PROVIDER_MODE === "live"
    ? new BrevoEmailProvider(env)
    : new MockEmailProvider(),
) {
  const store = accounts(db.mongo);
  await store.init();
  const log = logger(env, "mail");
  const connection = db.redis;
  const queue = new Queue(queueName, { connection });
  queue.on("error", () => log.error("Email queue unavailable"));
  // MongoDB commits the account mutation and mail intent together. Redis gets only the ID.
  let running = false;
  async function dispatch() {
    if (running) return;
    running = true;
    try {
      const pending = await store.mail
        .find({
          $or: [
            { status: "pending" },
            { status: "sending", lease: { $lt: new Date() } },
          ],
        })
        .sort({ createdAt: 1 })
        .limit(100)
        .toArray();
      if (pending.length)
        await queue.addBulk(
          pending.map(({ _id, kind }) => ({
            name: "send",
            data: { id: _id },
            opts: {
              jobId: _id,
              priority: ["reset", "verify", "changed"].includes(kind) ? 1 : 5,
              attempts: 5,
              backoff: { type: "exponential", delay: 2000 },
              removeOnComplete: true,
              removeOnFail: true,
            },
          })),
        );
    } catch {
      log.error("Outbox scan failed");
    } finally {
      running = false;
    }
  }
  const worker = new Worker<{ id: string }>(
    queueName,
    async (job) => {
      const id = job.data.id;
      const delivery = await store.mail.findOneAndUpdate(
        { _id: id, status: { $in: ["pending", "sending"] } },
        { $set: { status: "sending", lease: new Date(Date.now() + 60000) } },
      );
      if (!delivery) return;
      const { kind, userId } = delivery;
      try {
        const user = await store.users.findOne({ _id: userId });
        if (
          !user ||
          user.status === "suspended" ||
          ((kind === "verify" || kind === "reset") &&
            (user[kind]?.id !== id || user[kind].expiresAt <= new Date()))
        ) {
          await store.mail.updateOne(
            { _id: id },
            { $set: { status: "skipped" } },
          );
          return;
        }
        let recipient = user.email;
        if (kind === "invitation") {
          const scope = delivery.invitation;
          const member =
            scope &&
            (await store.staff.findOne({
              _id: scope.memberId,
              shopId: scope.shopId,
              status: "invited",
              expiresAt: { $gt: new Date() },
            }));
          if (
            !member ||
            !(await store.shops.findOne({
              _id: member.shopId,
              ownerId: userId,
              status: "active",
            }))
          ) {
            await store.mail.updateOne(
              { _id: id },
              { $set: { status: "skipped" } },
            );
            return;
          }
          recipient = member.email;
        }
        const now = new Date();
        const key = queueName + ":budget:" + now.toISOString().slice(0, 10);
        const count = await connection.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],172800) end; return n",
          1,
          key,
        );
        if (Number(count) > env.BREVO_EMAIL_DAILY_LIMIT) {
          const midnight = new Date(now);
          midnight.setUTCHours(24, 0, 0, 0);
          throw new DeliveryError(false, midnight.getTime() - now.getTime());
        }
        let link: string | undefined;
        if (kind === "verify" || kind === "reset") {
          const token = randomBytes(32).toString("base64url");
          const saved = await store.users.updateOne(
            { _id: userId, [kind + ".id"]: id },
            { $set: { [kind + ".hash"]: digest(token) } },
          );
          if (!saved.matchedCount) {
            await store.mail.updateOne(
              { _id: id },
              { $set: { status: "skipped" } },
            );
            return;
          }
          link = env.APP_URL + "/#/" + kind + "?token=" + token;
        }
        const messageId = await provider.send({
          ...render(
            kind,
            kind === "invitation" ? env.APP_URL + "/#/shops" : link,
          ),
          email: recipient,
          id,
        });
        await store.mail.updateOne(
          { _id: id },
          {
            $set: {
              messageId,
              status: env.EMAIL_PROVIDER_MODE === "live" ? "accepted" : "mock",
              updatedAt: new Date(),
            },
          },
        );
      } catch (err) {
        const final =
          job.attemptsMade >= 4 ||
          (err instanceof DeliveryError && err.permanent);
        await store.mail.updateOne(
          { _id: id },
          {
            $set: {
              status: final ? "failed" : "pending",
              updatedAt: new Date(),
            },
          },
        );
        if (final) throw new UnrecoverableError("Delivery failed");
        if (err instanceof DeliveryError && err.delay) {
          await worker.rateLimit(err.delay);
          throw Worker.RateLimitError();
        }
        throw new Error("Temporary delivery failure");
      }
    },
    {
      connection,
      concurrency: env.WORKER_CONCURRENCY,
      limiter: { max: 5, duration: 1000 },
    },
  );
  worker.on("error", () => log.error("Email worker unavailable"));
  worker.on("failed", () => log.warn("Email attempt failed"));
  const timer = setInterval(dispatch, 1500);
  await worker.waitUntilReady();
  await dispatch();
  return async () => {
    clearInterval(timer);
    await worker.close();
    await queue.close();
  };
}
