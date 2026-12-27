import { Queue } from "bullmq";
import { loadEnv } from "@mb/config";
import { connect, diagnosticQueue } from "@mb/database";
const env = loadEnv();
if (env.NODE_ENV !== "development") throw new Error("Development only");
const db = await connect(env);
const queue = new Queue(diagnosticQueue, { connection: db.redis });
try {
  await queue.add(
    "probe",
    {},
    { jobId: "development-probe", removeOnComplete: 10, removeOnFail: 10 },
  );
  console.log("Diagnostic job seeded");
} finally {
  await queue.close();
  await db.close();
}
