import { loadEnv, logger, onShutdown } from "@mb/config";
import { connect } from "@mb/database";
import { createApp } from "./app.js";
const env = loadEnv();
const log = logger(env, "api");
const db = await connect(env);
const server = createApp(env, db.ready).listen(env.API_PORT, () =>
  log.info({ port: env.API_PORT }, "API listening"),
);
onShutdown(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});
