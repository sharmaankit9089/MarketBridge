import mongoose from "mongoose";
import { Redis } from "ioredis";
import type { Settings } from "@mb/config";

export const diagnosticQueue = "marketbridge-infrastructure";
export async function connect(env: Settings, worker = false) {
  const mongo = mongoose.createConnection(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 3000,
    bufferCommands: false,
  });
  const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    connectTimeout: 3000,
    lazyConnect: true,
    ...(worker ? {} : { commandTimeout: 3000 }),
  });
  // Drivers may include credentials in error messages. Report only service state.
  redis.on("error", () => {});
  const close = async () => {
    redis.disconnect();
    await mongo.close();
  };
  async function ready() {
    if (mongo.readyState !== 1 || redis.status !== "ready" || !mongo.db)
      return false;
    const [hello, pong] = await Promise.all([
      mongo.db.admin().command({ hello: 1 }, { timeoutMS: 3000 }),
      redis.ping(),
    ]);
    return Boolean(hello.setName && hello.isWritablePrimary && pong === "PONG");
  }
  try {
    await Promise.all([mongo.asPromise(), redis.connect()]);
    if (!(await ready())) throw new Error("Dependencies not ready");
    return { mongo, redis, ready, close };
  } catch {
    await close();
    throw new Error("Dependency startup failed");
  }
}
export * from "./billing.js";
export * from "./campaigns.js";
export * from "./templates.js";
export * from "./customers.js";
export * from "./accounts.js";
export * from "./shops.js";
export * from "./whatsapp.js";
