import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { resolve, dirname } from "node:path";
import { URL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { loadEnv } from "@mb/config";
import { connect } from "@mb/database";

const ci = process.argv.includes("--ci");
const localUri =
  "mongodb://127.0.0.1:27017/marketbridge?replicaSet=rs0&directConnection=true";
// The API, worker and seed subprocesses must all use the verification replica.
if (ci) process.env.MONGODB_URI = localUri;
const env = loadEnv();
const host = "127.0.0.1";
const children = new Set();
let stopping = false;
let ownsMongo = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  if (ownsMongo) {
    const client = new MongoClient(
      "mongodb://127.0.0.1:27017/?directConnection=true",
      { serverSelectionTimeoutMS: 1500, socketTimeoutMS: 5000 },
    );
    try {
      await client.db("admin").command({ shutdown: 1, force: true });
    } catch {
      // A successful shutdown closes the admin socket.
    } finally {
      await client.close();
    }
  }
  for (const child of [...children].reverse()) child.kill("SIGTERM");
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
function start(command, args, cwd = ".") {
  if (stopping) throw Error("Startup stopped");
  const child = spawn(command, args, {
    cwd,
    stdio: "inherit",
    windowsHide: true,
  });
  children.add(child);
  child.once("error", () => {
    console.error(
      "Cannot start " + command + ". Run pnpm setup:local or check PATH.",
    );
    void stop(1);
  });
  child.once("exit", (code) => {
    children.delete(child);
    if (!stopping) {
      console.error(command + " exited (" + code + ")");
      void stop(1);
    }
  });
}
async function free(port) {
  await new Promise((ok, fail) => {
    const server = createServer();
    server.once("error", () =>
      fail(
        Error(
          "Port " +
            port +
            " is occupied. Stop its owner or use pnpm dev:apps with existing services.",
        ),
      ),
    );
    server.listen(port, host, () => server.close(ok));
  });
}
async function waitFor(check, label) {
  const end = Date.now() + 90000;
  do {
    if (stopping) throw Error("Startup stopped");
    if (await check().catch(() => false)) return;
    await delay(500);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + label);
}
async function main() {
  if (
    ci &&
    (env.NODE_ENV !== "development" ||
      env.EMAIL_PROVIDER_MODE !== "mock" ||
      env.WHATSAPP_PROVIDER_MODE !== "mock" ||
      env.PAYMENT_PROVIDER_MODE !== "mock")
  )
    throw Error("Verification requires local mock providers");
  const localMongo = env.MONGODB_URI === localUri;
  const mongoUrl = new URL(env.MONGODB_URI);
  if (
    env.NODE_ENV !== "development" ||
    (!localMongo &&
      (mongoUrl.protocol !== "mongodb+srv:" || mongoUrl.pathname.length < 2)) ||
    env.REDIS_URL !== "redis://127.0.0.1:6379"
  )
    throw Error("For externally managed MongoDB and Redis use pnpm dev:apps");
  if (localMongo) await free(27017);
  for (const port of [6379, env.API_PORT, 5173]) await free(port);
  const win = process.platform === "win32";
  const mongo = resolve(".local/mongo-8.0.40/bin/mongod");
  const redis = resolve(".local/redis-7.4.11/redis-server.exe");
  // Keep persistent jobs separate across databases, including after switching back.
  const storage = ci
    ? "verification"
    : localMongo
      ? "data"
      : "remote-" +
        createHash("sha256")
          .update(mongoUrl.hostname + mongoUrl.pathname)
          .digest("hex")
          .slice(0, 24);
  const root = resolve(".local", storage);
  await mkdir(resolve(root, "redis"), { recursive: true });
  if (localMongo) {
    await mkdir(resolve(root, "mongo"), { recursive: true });
    start(
      win ? "wsl.exe" : existsSync(mongo) ? mongo : "mongod",
      [
        ...(win
          ? [
              "-d",
              "Ubuntu",
              "--exec",
              "bash",
              "-c",
              'set -eu; cd ~/.local/share/marketbridge; mkdir -p "$1"; cd "$1"; shift; exec ../mongo-8.0.40/bin/mongod "$@"',
              "mongod",
              storage,
            ]
          : []),
        "--bind_ip",
        host,
        "--port",
        "27017",
        "--dbpath",
        ".",
        "--replSet",
        "rs0",
        "--wiredTigerCacheSizeGB",
        "0.25",
        "--logpath",
        "mongod.log",
        "--logappend",
      ],
      resolve(root, "mongo"),
    );
  }
  start(
    win && existsSync(redis) ? redis : "redis-server",
    [
      "--bind",
      host,
      "--port",
      "6379",
      "--appendonly",
      "yes",
      "--maxmemory-policy",
      "noeviction",
      "--maxclients",
      "1024",
      "--loglevel",
      "warning",
    ],
    resolve(root, "redis"),
  );
  if (localMongo) {
    await waitFor(async () => {
      const client = new MongoClient(
        "mongodb://127.0.0.1:27017/?directConnection=true",
        { serverSelectionTimeoutMS: 1000 },
      );
      try {
        const admin = client.db("admin");
        const hello = await admin.command({ hello: 1 });
        if (hello.isreplicaset && !hello.setName) {
          await admin.command({
            replSetInitiate: {
              _id: "rs0",
              members: [{ _id: 0, host: "127.0.0.1:27017" }],
            },
          });
        }
        return hello.setName === "rs0" && hello.isWritablePrimary;
      } finally {
        await client.close();
      }
    }, "local MongoDB primary");
    ownsMongo = true;
  }
  await waitFor(async () => {
    const db = await connect(env);
    await db.close();
    return true;
  }, "MongoDB replica and Redis");
  console.log(
    localMongo
      ? "Native MongoDB and Redis ready"
      : "Remote MongoDB and local Redis ready",
  );
  for (const [app, entry] of [
    ["api", "server"],
    ["worker", "index"],
  ]) {
    start(
      process.execPath,
      ci
        ? ["apps/" + app + "/dist/" + entry + ".js"]
        : ["--import", "tsx", "apps/" + app + "/src/" + entry + ".ts"],
    );
  }
  const web = createRequire(resolve("apps/web/package.json"));
  start(
    process.execPath,
    [resolve(dirname(web.resolve("vite/package.json")), "bin/vite.js")],
    "apps/web",
  );
  if (ci) {
    await waitFor(
      async () =>
        (await globalThis.fetch("http://127.0.0.1:5000/api/v1/health/ready"))
          .ok,
      "API",
    );
    for (const args of [
      ["exec", "tsx", "scripts/seed.ts"],
      [
        "exec",
        "vitest",
        "run",
        "tests/integration",
        "--no-file-parallelism",
        "--disableConsoleIntercept",
      ],
      ["test:e2e", "--workers=1"],
    ]) {
      const result = await new Promise((ok, fail) => {
        const cli = process.env.npm_execpath;
        const child = spawn(
          cli.endsWith(".exe") ? cli : process.execPath,
          cli.endsWith(".exe") ? args : [cli, ...args],
          { stdio: "inherit" },
        );
        child.once("error", fail);
        child.once("exit", ok);
      });
      if (result !== 0) throw Error("Verification failed");
    }
    await stop(0);
  }
}
main().catch((e) => {
  if (!stopping) console.error(e.message);
  void stop(1);
});
