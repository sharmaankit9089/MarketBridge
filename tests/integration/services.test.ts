import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { Queue, QueueEvents, Worker } from "bullmq";
import { parseEnv } from "@mb/config";
import { connect, diagnosticQueue } from "@mb/database";

it("aborts a real MongoDB write and receives a worker result", async () => {
  const env = parseEnv({ NODE_ENV: "test" });
  const db = await connect(env, true);
  const queue = new Queue(diagnosticQueue, { connection: db.redis });
  const events = new QueueEvents(diagnosticQueue, { connection: db.redis });
  const session = await db.mongo.startSession();
  const collection = db.mongo.useDb("marketbridge_test").collection("probes");
  const id = randomUUID();
  try {
    expect(await db.ready()).toBe(true);
    await collection.updateOne(
      { id },
      { $set: { value: 0 } },
      { upsert: true },
    );
    session.startTransaction();
    await collection.updateOne({ id }, { $set: { value: 1 } }, { session });
    expect(await collection.findOne({ id }, { session })).toMatchObject({
      value: 1,
    });
    await session.abortTransaction();
    expect(await collection.findOne({ id })).toMatchObject({ value: 0 });
    await events.waitUntilReady();
    const job = await queue.add(
      "probe",
      {},
      { jobId: id, removeOnComplete: 50, removeOnFail: 50 },
    );
    expect(await job.waitUntilFinished(events, 10000)).toBe("ready");
    await job.remove();
  } finally {
    await session.endSession();
    await collection.deleteOne({ id });
    await Promise.all([queue.close(), events.close()]);
    await db.close();
  }
}, 25000);

it("reconnects an isolated Redis client and drains a delayed job after worker replacement", async () => {
  const db = await connect(parseEnv({ NODE_ENV: "test" }), true);
  const name = "recovery-" + randomUUID();
  const connection = db.redis;
  const queue = new Queue(name, { connection });
  const events = new QueueEvents(name, { connection });
  let worker = new Worker(name, async () => "first", { connection });
  try {
    await worker.waitUntilReady();
    await events.waitUntilReady();
    await worker.close();
    const job = await queue.add(
      "probe",
      {},
      { delay: 200, removeOnComplete: 10 },
    );
    const ready = new Promise<void>((resolve) =>
      connection.once("ready", () => resolve()),
    );
    connection.disconnect(true);
    await ready;
    expect(await db.ready()).toBe(true);
    worker = new Worker(name, async () => "replacement", { connection });
    expect(await job.waitUntilFinished(events, 10000)).toBe("replacement");
  } finally {
    await worker.close();
    await queue.obliterate({ force: true });
    await Promise.all([events.close(), queue.close()]);
    await db.close();
  }
}, 25000);
