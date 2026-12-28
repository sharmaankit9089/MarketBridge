import { authService } from "./modules/auth/service.js";
import { accounts } from "@mb/database";
import { loadEnv, logger, onShutdown } from "@mb/config";
import { connect } from "@mb/database";
import { createApp } from "./app.js";
const env = loadEnv();
const log = logger(env, "api");
const db = await connect(env);
const store = accounts(db.mongo);
await store.init();
const auth = authService(store, env);
await auth.bootstrap();
const server = createApp(env, db.ready, { store, auth }).listen(
  env.API_PORT,
  () => log.info({ port: env.API_PORT }, "API listening"),
);
onShutdown(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});
