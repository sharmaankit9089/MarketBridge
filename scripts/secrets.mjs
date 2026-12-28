import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const template = readFileSync(".env.example", "utf8");
const generated = template.replace(
  /^(JWT_ACCESS_SECRET|JWT_REFRESH_SECRET|DATA_ENCRYPTION_KEY|META_WEBHOOK_VERIFY_TOKEN)=(?=\r?$)/gm,
  (_, name) => name + "=" + randomBytes(32).toString("hex"),
);
writeFileSync(".env", generated, { flag: "wx", mode: 0o600 });
console.log("Created local .env");
