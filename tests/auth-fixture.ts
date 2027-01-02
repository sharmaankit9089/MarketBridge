import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "@mb/config";
import { accounts, connect } from "@mb/database";
import { createApp } from "../apps/api/src/app.js";
import { authService } from "../apps/api/src/modules/auth/service.js";
import { startMail } from "../apps/worker/src/mail/worker.js";
import { startWhatsApp } from "../apps/worker/src/whatsapp.js";
import { MockEmailProvider } from "../apps/worker/src/mail/providers.js";
import type { EmailProvider } from "../apps/worker/src/mail/providers.js";
export const testGrant = () => ({
  mode: "mock" as const,
  until: new Date(Date.now() + 86400000),
  subscriptionId: randomUUID(),
  limits: {
    features: ["customers", "templates", "analytics"],
    customerLimit: 10000,
    staffLimit: 10,
    campaignEntitlements: true,
  },
});
export async function fixture(provider?: EmailProvider, budget = 300) {
  const id = "auth_test_" + randomUUID().replaceAll("-", "");
  const env = parseEnv({
    NODE_ENV: "test",
    BREVO_EMAIL_DAILY_LIMIT: String(budget),
    LOG_LEVEL: "silent",
    MONGODB_URI:
      "mongodb://127.0.0.1:27017/" +
      id +
      "?replicaSet=rs0&directConnection=true",
    SUPER_ADMIN_EMAIL: "admin@example.org",
    SUPER_ADMIN_PASSWORD: randomUUID(),
  });
  const db = await connect(env, true);
  const folder = await mkdtemp(join(tmpdir(), "mb-test-"));
  const store = accounts(db.mongo);
  await store.initCustomers();
  await store.initTemplates();
  await store.initCampaigns();
  await store.initBilling();
  const auth = authService(store, env);
  const closeWorker = await startMail(
    db,
    env,
    id,
    provider ?? new MockEmailProvider(folder),
  );
  await auth.bootstrap();
  const app = createApp(env, db.ready, { store, auth });
  async function token(kind: "verify" | "reset") {
    for (let i = 0; i < 100; i++) {
      for (const file of await readdir(folder)) {
        const html = await readFile(join(folder, file), "utf8");
        const token = html.split("/#/" + kind + "?token=")[1]?.split('"')[0];
        if (token) {
          await unlink(join(folder, file));
          return token;
        }
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error("Mock email timed out");
  }
  async function close() {
    await closeWorker();
    if (db.mongo.name === id) await db.mongo.dropDatabase();
    const keys = await db.redis.keys("*" + id + ":*");
    if (keys.length) await db.redis.del(...keys);
    await db.close();
    for (const file of await readdir(folder)) await unlink(join(folder, file));
    await rmdir(folder);
  }
  const webhooks = () => startWhatsApp(db, env, id + "-wa");
  return { db, app, store, env, auth, token, close, webhooks };
}
