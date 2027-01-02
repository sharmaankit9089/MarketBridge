import { Router, raw } from "express";
import { z } from "zod";
import type { Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import {
  Conflict,
  InvalidSignature,
  ProviderError,
  receive,
  ref,
} from "@mb/billing";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import { billing, planInput } from "./service.js";
function translate(e: unknown): never {
  if (e instanceof InvalidSignature)
    throw new HttpError(
      401,
      "INVALID_SIGNATURE",
      "Signature verification failed",
    );
  if (
    e instanceof Conflict ||
    (e instanceof Error && "code" in e && e.code === 11000)
  )
    throw new HttpError(
      409,
      "BILLING_CONFLICT",
      "Check your current subscription and refresh billing",
    );
  if (e instanceof ProviderError)
    throw new HttpError(
      502,
      "PROVIDER_ERROR",
      "Provider did not confirm this action. Check subscription and payment method support before retrying.",
    );
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    throw new HttpError(400, "INVALID_REQUEST", "Check billing details");
  throw e;
}
export function razorpayHook(env: Settings, db: Accounts) {
  return Router().post(
    "/",
    raw({ type: "application/json", limit: "256kb", inflate: false }),
    async (req, res) => {
      try {
        if (!Buffer.isBuffer(req.body)) throw new InvalidSignature();
        await receive(
          db,
          env,
          req.body,
          req.get("x-razorpay-signature") ?? "",
          req.get("x-razorpay-event-id") ?? "",
        );
        res
          .status(202)
          .json({ success: true, message: "Webhook acknowledged", data: {} });
      } catch (e) {
        translate(e);
      }
    },
  );
}
const id = z.uuid();
export const commands = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("plan"), plan: planInput }),
  z.strictObject({ action: z.literal("archive"), planId: id }),
  z.strictObject({
    action: z.literal("override"),
    shopId: id,
    planId: id,
    reason: z.string().trim().min(5).max(180),
    days: z.number().int().min(1).max(30),
  }),
  z.strictObject({ action: z.literal("subscribe"), shopId: id, planId: id }),
  z.strictObject({
    action: z.literal("verify"),
    shopId: id,
    subscriptionId: id,
    paymentId: ref,
    signature: z.string(),
  }),
  z.strictObject({
    action: z.literal("change"),
    shopId: id,
    subscriptionId: id,
    planId: id,
  }),
  z.strictObject({
    action: z.literal("cancel"),
    shopId: id,
    subscriptionId: id,
  }),
  z.strictObject({
    action: z.literal("mock"),
    shopId: id,
    subscriptionId: id,
    event: z.enum(["activate", "renew", "fail", "expire"]),
  }),
]);
export function billingRoutes(env: Settings, auth: Auth, db: Accounts) {
  return Router().all("/", async (req, res) => {
    const { user } = await auth.authenticate(req.headers.authorization);
    const service = billing(db, env, user);
    async function execute() {
      if (req.method === "GET") {
        const { shopId, page } = z
          .strictObject({
            shopId: id.optional(),
            page: z.coerce.number().int().positive().max(100000).default(1),
          })
          .parse(req.query);
        return service.report(shopId, page);
      }
      if (
        req.method !== "POST" ||
        !env.CORS_ORIGINS.includes(req.get("Origin") ?? "") ||
        req.get("X-MarketBridge") !== "1" ||
        !req.is("application/json")
      )
        throw new HttpError(403, "FORBIDDEN", "Request denied");
      const c = commands.parse(req.body);
      switch (c.action) {
        case "plan":
          return service.createPlan(c.plan);
        case "archive":
          return service.archive(c.planId);
        case "override":
          return service.override(c.shopId, c.planId, c.reason, c.days);
        case "subscribe":
          return service.subscribe(c.shopId, c.planId);
        case "verify":
          return service.verify(
            c.shopId,
            c.subscriptionId,
            c.paymentId,
            c.signature,
          );
        case "cancel":
          return service.modify(c.shopId, c.subscriptionId);
        case "change":
          return service.modify(c.shopId, c.subscriptionId, c.planId);
        case "mock":
          return service.mock(c.shopId, c.subscriptionId, c.event);
      }
    }
    try {
      res.json({
        success: true,
        message: "Billing updated",
        data: (await execute()) ?? {},
      });
    } catch (e) {
      translate(e);
    }
  });
}
