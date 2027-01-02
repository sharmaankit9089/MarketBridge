import { writeFileSync } from "node:fs";
import {
  business,
  permissions,
  templateDraft,
  healthSchema,
  errorSchema,
} from "@mb/shared";
import { commands } from "../apps/api/src/modules/billing/routes.ts";
import { hook } from "../packages/billing/src/index.ts";
import { query as shops } from "../apps/api/src/modules/shops/routes.ts";
import {
  query as customers,
  tag,
} from "../apps/api/src/modules/customers/routes.ts";
import { fields } from "../apps/api/src/modules/campaigns/routes.ts";
import { result } from "../apps/api/src/modules/whatsapp/routes.ts";
import { envelope } from "../apps/api/src/modules/whatsapp/webhooks.ts";
function schema(z) {
  const value = z.toJSONSchema({ io: "input", unrepresentable: "any" });
  delete value.$schema;
  return value;
}
const str = { type: "string" },
  id = { ...str, format: "uuid" },
  bool = { type: "boolean" },
  num = { type: "integer" },
  page = { ...num, minimum: 1 },
  email = { ...str, format: "email", maxLength: 254 },
  password = {
    ...str,
    minLength: 12,
    format: "password",
    description: "Maximum 72 UTF-8 bytes",
  },
  token = { ...str, pattern: "^[-_A-Za-z0-9]{43}$" },
  time = { ...str, format: "date-time" },
  obj = { type: "object" },
  array = (items) => ({ type: "array", items }),
  record = (properties, required = Object.keys(properties)) => ({
    ...obj,
    properties,
    ...(required.length ? { required } : {}),
  }),
  body = (p, r) => ({ ...record(p, r), additionalProperties: false }),
  empty = body({}),
  list = array(obj),
  choice = (...values) => ({ ...str, enum: values });
const user = record({ id, email, name: str, role: str, status: str }),
  grant = record({ accessToken: str, user }),
  launch = record({ campaignId: id, status: str }),
  campaign = record({
    _id: id,
    name: str,
    status: str,
    eligible: num,
    runAt: time,
  }),
  plan = record({ _id: id, name: str, priceInPaise: num }),
  responseHeaders = {
    "X-Request-Id": { schema: id, description: "Correlation ID" },
  };
const paths = {},
  examples = [],
  json = (schema) => ({ "application/json": { schema } }),
  param = (name, where, schema, required = true) => ({
    name,
    in: where,
    required,
    schema,
  });
function add(
  method,
  path,
  summary,
  {
    data = obj,
    input,
    query = {},
    required = [],
    headers = {},
    security = "access",
    status = 200,
    plain = false,
    extra = false,
  } = {},
) {
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map(([, p]) =>
    param(p, "path", p === "kind" ? choice("support", "audit") : id),
  );
  for (const [name, type] of Object.entries(query))
    parameters.push(param(name, "query", type, required.includes(name)));
  if (method !== "get" && !path.includes("webhooks") && !path.includes("brevo"))
    headers = {
      Origin: { ...str, format: "uri" },
      "X-MarketBridge": { const: "1", type: "string" },
      ...headers,
    };
  for (const [name, type] of Object.entries(headers))
    parameters.push(param(name, "header", type));
  const content = plain
    ? { "text/plain": { schema: str } }
    : json(
        path.includes("/health/")
          ? schema(healthSchema)
          : record({
              success: { const: true, type: "boolean" },
              message: str,
              data,
            }),
      );
  const response = {
    description: summary,
    headers: { ...responseHeaders },
    ...([204, 302].includes(status) ? {} : { content }),
  };
  if (status === 302)
    response.headers.Location = {
      schema: str,
      description: "Validated wa.me destination",
    };
  if (data === grant)
    response.headers["Set-Cookie"] = {
      schema: str,
      description: "Rotated HttpOnly mb_refresh",
    };
  const responses = {
    [status]: response,
    default: {
      description:
        "Rejected or unavailable. Check the HTTP status and request ID.",
      headers: responseHeaders,
      content: plain
        ? { "text/plain": { schema: str }, ...json(schema(errorSchema)) }
        : json(schema(errorSchema)),
    },
  };
  if (extra) responses[201] = { ...response, description: "Saved draft" };
  (paths[path] ??= {})[method] = {
    summary,
    tags: [path.split("/")[1]],
    operationId: method + path.replace(/[^a-zA-Z0-9]/g, "_"),
    security: security ? [{ [security]: [] }] : [],
    parameters,
    ...(input ? { requestBody: { required: true, content: json(input) } } : {}),
    responses,
  };
  const url =
    "{{baseUrl}}" +
    path.replace(/\{(\w+)\}/g, "{{$1}}") +
    (required.length
      ? "?" + required.map((k) => k + "={{" + k + "}}").join("&")
      : "");
  const header = Object.keys(headers).map((key) => ({
    key,
    value:
      key === "Origin"
        ? "{{origin}}"
        : key === "X-MarketBridge"
          ? "1"
          : "{{" + key + "}}",
  }));
  if (security === "access" || security === "brevo")
    header.push({ key: "Authorization", value: "Bearer {{" + security + "}}" });
  if (input) header.push({ key: "Content-Type", value: "application/json" });
  examples.push({
    name: summary,
    request: {
      method: method.toUpperCase(),
      url,
      header,
      ...(input
        ? { body: { mode: "raw", raw: JSON.stringify(sample(input), null, 2) } }
        : {}),
    },
  });
}
function sample(s) {
  if (s.anyOf || s.oneOf) return sample((s.anyOf || s.oneOf)[0]);
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  if (s.type === "object")
    return Object.fromEntries(
      (s.required || []).map((k) => [k, sample(s.properties[k])]),
    );
  if (s.type === "array") return [];
  if (s.type === "boolean") return false;
  if (["integer", "number"].includes(s.type)) return s.minimum ?? 1;
  return (
    {
      uuid: "{{id}}",
      email: "{{email}}",
      password: "{{password}}",
      "date-time": "{{scheduleAt}}",
    }[s.format] ?? "{{value}}"
  );
}
const get = (p, s, o) => add("get", p, s, o),
  post = (p, s, input = empty, o) => add("post", p, s, { input, ...o }),
  pub = { security: null };
for (const k of ["live", "ready"]) get("/health/" + k, "Check " + k, pub);
get("/pricing", "Read active plans", {
  ...pub,
  data: record({ mode: str, plans: array(plan) }),
});
get("/dashboard", "Read tenant overview or admin tab", {
  query: {
    shopId: id,
    page,
    tab: choice("overview", "campaigns", "subscriptions", "integrations"),
  },
});
for (const [path, props] of Object.entries({
  register: { name: str, email, password },
  "forgot-password": { email },
  "resend-verification": { email },
}))
  post("/auth/" + path, path, body(props), { ...pub, status: 202 });
post("/auth/verify-email", "Verify email", body({ token }), pub);
post(
  "/auth/reset-password",
  "Reset password",
  body({ token, newPassword: password }),
  pub,
);
post("/auth/login", "Sign in", body({ email, password }), {
  ...pub,
  data: grant,
});
post("/auth/refresh", "Rotate session", empty, {
  security: "refresh",
  data: grant,
});
get("/auth/me", "Current profile", { data: user });
get("/auth/sessions", "List sessions", {
  data: array(record({ id, current: bool, createdAt: time, expiresAt: time })),
});
post("/auth/logout", "End session");
post("/auth/sessions/{id}/revoke", "Revoke session");
post(
  "/auth/change-password",
  "Change password",
  body({ currentPassword: password, newPassword: password }),
);
post(
  "/auth/accounts/{id}/status",
  "Admin account status",
  body({ status: choice("active", "suspended") }),
);
post(
  "/auth/brevo/events",
  "Mail delivery callback",
  record({ event: str, "message-id": str }),
  { status: 204, security: "brevo" },
);
const base = "/shops/{id}",
  permissionsSchema = schema(permissions);
get("/shops", "Shop directory", { query: schema(shops).properties });
post("/shops", "Create shop", schema(business), { status: 201 });
get("/shops/platform/{kind}", "Platform support or audit", { query: { page } });
post("/shops/invitations/{invite}/accept", "Accept invitation");
get(base, "Shop detail");
add("put", base, "Update shop", { input: schema(business) });
post(
  base + "/staff",
  "Invite staff",
  body({ email, permissions: permissionsSchema }),
  { status: 201 },
);
add("patch", base + "/staff/{member}", "Set staff permissions", {
  input: body({ permissions: permissionsSchema }),
});
add("delete", base + "/staff/{member}", "Remove staff", { input: empty });
post(base + "/support", "Open ticket", body({ subject: str, body: str }), {
  status: 201,
});
post(
  base + "/support/{ticket}/resolve",
  "Resolve ticket",
  body({ reply: str }),
);
post(
  base + "/status",
  "Admin shop transition",
  body({ action: choice("approve", "suspend", "reactivate") }),
);
get("/q/{code}", "Scan QR code", { ...pub, status: 302 });
get(base + "/qr", "Get QR code");
post(base + "/qr", "Rotate QR code");
get(base + "/customers", "Search contacts or export base64 file", {
  query: schema(customers).properties,
  data: {
    oneOf: [record({ rows: list, total: num, page }), record({ content: str })],
  },
});
get(base + "/customers/{target}", "Customer history");
add("patch", base + "/customers/{target}", "Replace tags", {
  input: body({ tags: { ...array(schema(tag)), maxItems: 20 } }),
});
add("delete", base + "/customers/{target}", "Remove contact", { input: empty });
get(base + "/whatsapp", "Connection summary");
for (const [key, input] of Object.entries({
  start: empty,
  complete: schema(result),
  health: empty,
  disconnect: body({ localOnly: bool }, []),
}))
  post(base + "/whatsapp/" + key, "WhatsApp " + key, input);
get(base + "/templates", "Template library");
for (const [key, input] of Object.entries({
  sync: empty,
  draft: schema(templateDraft),
  select: body({ id }),
  submit: body({ id }),
}))
  post(base + "/templates/" + key, "Templates " + key, input);

const scope = { query: { shopId: id }, required: ["shopId"] },
  paged = { ...scope, query: { shopId: id, page } },
  keyed = {
    ...scope,
    headers: { "Idempotency-Key": { ...str, maxLength: 128 } },
    status: 202,
    data: launch,
  },
  c = "/campaigns/{id}";
get("/campaigns/config", "Read delivery mode", {
  ...scope,
  data: record({ live: bool, enabled: bool }),
});
get("/campaigns", "List campaigns", { ...paged, data: array(campaign) });
post(
  "/campaigns/estimate",
  "Estimate audience and cost",
  schema(fields),
  scope,
);
post("/campaigns", "Create draft or launch campaign", schema(fields), {
  ...keyed,
  extra: true,
});
get(c, "Read campaign", { ...scope, data: campaign });
get(c + "/analytics", "Delivery metrics", scope);
get(c + "/recipients", "Recipient page", { ...paged, data: list });
post(c + "/cancel", "Cancel campaign", empty, scope);
post(
  c + "/launch",
  "Launch draft",
  body({ confirmLive: { const: true } }, []),
  keyed,
);
post(
  c + "/schedule",
  "Schedule draft",
  body({ scheduleAt: time, confirmLive: { const: true } }, ["scheduleAt"]),
  keyed,
);
get("/billing", "Read shop or platform billing", {
  query: { shopId: id, page },
});
post("/billing", "Execute billing command", schema(commands));
get("/webhooks/whatsapp", "Verify callback challenge", {
  ...pub,
  plain: true,
  query: {
    "hub.mode": choice("subscribe"),
    "hub.verify_token": str,
    "hub.challenge": str,
  },
  required: ["hub.mode", "hub.verify_token", "hub.challenge"],
});
post("/webhooks/whatsapp", "Accept signed Meta events", schema(envelope), {
  ...pub,
  plain: true,
  headers: { "X-Hub-Signature-256": str },
});
post("/webhooks/razorpay", "Accept signed billing event", schema(hook), {
  ...pub,
  status: 202,
  headers: { "X-Razorpay-Event-Id": str, "X-Razorpay-Signature": str },
});
const spec = {
  openapi: "3.1.0",
  info: {
    title: "MarketBridge",
    version: "1.0.0",
    description:
      "Use JSON with X-MarketBridge and the configured web Origin. Shop operations require active membership and permissions. Live launch requires confirmLive=true. See API_DOCUMENTATION.md for errors and environment gates.",
  },
  servers: [{ url: "http://localhost:5000/api/v1" }, { url: "/api/v1" }],
  paths,
  components: {
    securitySchemes: {
      access: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      brevo: { type: "http", scheme: "bearer" },
      refresh: { type: "apiKey", in: "cookie", name: "mb_refresh" },
    },
  },
};
const collection = {
  info: {
    name: "MarketBridge local templates",
    schema:
      "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  variable: [
    { key: "baseUrl", value: spec.servers[0].url },
    { key: "origin", value: "http://localhost:5173" },
  ],
  item: examples,
};
for (const [name, value] of [
  ["openapi.yaml", spec],
  ["MarketBridge.postman_collection.json", collection],
])
  writeFileSync("docs/" + name, JSON.stringify(value, null, 2) + "\n");
console.log(examples.length + " operations");
