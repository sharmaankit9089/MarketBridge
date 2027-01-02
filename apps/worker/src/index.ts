import { startBilling } from "./billing.js";
import { startCampaigns } from "./campaigns.js";
import { startWhatsApp } from "./whatsapp.js";
import { startMail } from "./mail/worker.js";
import { Worker } from "bullmq";
import { loadEnv, logger, onShutdown } from "@mb/config";
import { connect, diagnosticQueue } from "@mb/database";
const env = loadEnv();
const log = logger(env, "worker");
const db = await connect(env, true);
const worker = new Worker(
  diagnosticQueue,
  async (job) => {
    if (job.name !== "probe") throw new Error("Unsupported diagnostic job");
    if (!(await db.ready())) throw new Error("Dependencies unavailable");
    return "ready";
  },
  { connection: db.redis, concurrency: env.WORKER_CONCURRENCY },
);
worker.on("error", () => log.error("Queue connection error"));
worker.on("failed", () => log.warn("Diagnostic failed"));
worker.on("completed", () => log.info("Diagnostic completed"));
await worker.waitUntilReady();
const closeMail = await startMail(db, env);
const closeWhatsApp = await startWhatsApp(db, env);
const closeBilling = await startBilling(db, env);
const closeCampaigns = await startCampaigns(db, env);
log.info("Worker ready");
onShutdown(async () => {
  try {
    await closeBilling();
    await closeCampaigns();
    await closeWhatsApp();
    await closeMail();
    await worker.close();
  } finally {
    await db.close();
  }
});
