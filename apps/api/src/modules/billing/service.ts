import { randomUUID } from "node:crypto";
import type { Settings } from "@mb/config";
import type { Accounts, Account, Plan, Subscription } from "@mb/database";
import {
  provider,
  RejectedRequest,
  Conflict,
  reconcile,
  InvalidSignature,
  keys,
  valid,
  day,
  planLimits,
  simulate,
} from "@mb/billing";
import { z } from "zod";
import { HttpError } from "../../error.js";
const feature = z.enum(["customers", "templates", "analytics"]);
export const planInput = z.strictObject({
  name: z.string().trim().min(2).max(70),
  description: z.string().trim().min(1).max(250),
  priceInPaise: z.number().int().min(100).max(100000000),
  features: z.array(feature).max(3),
  campaignEntitlements: z.boolean(),
  customerLimit: z.number().int().positive().max(10000),
  staffLimit: z.number().int().nonnegative().max(500),
});
const denied = () => new HttpError(403, "FORBIDDEN", "Billing access denied");
export function billing(db: Accounts, env: Settings, user: Account) {
  const mode = env.PAYMENT_PROVIDER_MODE,
    api = provider(db, env);
  function admin() {
    if (user.role !== "SUPER_ADMIN") throw denied();
  }
  async function owner(shopId: string) {
    const membership = await db.membership(shopId, user._id);
    if (membership?.role !== "SHOP_OWNER") throw denied();
    return membership.shop;
  }
  async function activePlan(id: string) {
    const p = await db.plans.findOne({ _id: id, mode, status: "active" });
    if (!p) throw new Conflict();
    return p;
  }
  async function createPlan(input: z.infer<typeof planInput>) {
    admin();
    const prior = await db.plans.findOne(
      { mode, name: input.name },
      { sort: { version: -1 } },
    );
    const razorpayPlanId = await api.plan(input);
    const now = new Date();
    const p: Plan = {
      ...input,
      _id: randomUUID(),
      mode,
      currency: "INR",
      billingInterval: "monthly",
      razorpayPlanId,
      version: (prior?.version ?? 0) + 1,
      status: "active",
      createdAt: now,
      updatedAt: now,
    };
    await db.transaction(async (session) => {
      await db.plans.updateMany(
        { mode, name: p.name, status: "active" },
        { $set: { status: "archived", updatedAt: now } },
        { session },
      );
      await db.plans.insertOne(p, { session });
    });
    return p;
  }
  async function archive(id: string) {
    admin();
    await db.plans.updateOne(
      { _id: id, mode },
      { $set: { status: "archived", updatedAt: new Date() } },
    );
  }
  async function override(
    shopId: string,
    planId: string,
    reason: string,
    days: number,
  ) {
    admin();
    const plan = await activePlan(planId),
      until = new Date(Date.now() + day * days);
    await db.transaction(async (session) => {
      if (
        !(
          await db.shops.updateOne(
            { _id: shopId },
            {
              $set: {
                override: {
                  mode,
                  planId,
                  until,
                  reason,
                  actorId: user._id,
                  limits: planLimits(plan),
                },
              },
            },
            { session },
          )
        ).matchedCount
      )
        throw new Conflict();
      await db.record(
        session,
        shopId,
        user._id,
        "billing.override",
        planId + " until " + until.toISOString() + " " + reason,
        "Temporary plan access through " + until.toISOString(),
      );
    });
  }
  async function subscribe(shopId: string, planId: string) {
    const shop = await owner(shopId);
    if (shop.status !== "active") throw denied();
    const p = await activePlan(planId);
    const _id = randomUUID(),
      now = new Date();
    const s: Subscription = {
      _id,
      shopId,
      planId,
      mode,
      open: true,
      status: "creating",
      accessUntil: new Date(0),
      createdAt: now,
      checkedAt: now,
      revision: 0,
    };
    await db.transaction(async (session) => {
      await db.subscriptions.insertOne(s, { session });
      await db.shops.updateOne(
        { _id: shopId },
        {
          $set: {
            subscriptionStatus: "inactive",
            billing: {
              subscriptionId: _id,
              mode,
              until: new Date(0),
              limits: planLimits(p),
            },
          },
        },
        { session },
      );
      await db.record(session, shopId, user._id, "billing.subscribe", planId);
    });
    try {
      const remote = await api.create(p.razorpayPlanId, shopId, _id);
      if (remote.plan_id !== p.razorpayPlanId) throw new Conflict();
      await db.subscriptions.updateOne(
        { _id, shopId, mode },
        { $set: { providerId: remote.id, status: remote.status } },
      );
      return {
        subscriptionId: _id,
        providerId: remote.id,
        key: mode === "razorpay" ? env.RAZORPAY_KEY_ID : undefined,
        mode,
      };
    } catch (error) {
      await db.subscriptions.updateOne(
        { _id, shopId, mode },
        error instanceof RejectedRequest
          ? { $set: { open: false, status: "rejected", syncError: false } }
          : { $set: { syncError: true } },
      );
      throw error;
    }
  }
  async function subscription(shopId: string, id: string) {
    await owner(shopId);
    const s = await db.subscriptions.findOne({
      _id: id,
      mode,
      shopId,
      open: true,
    });
    if (!s?.providerId) throw new Conflict();
    return { ...s, providerId: s.providerId };
  }
  async function verify(
    shopId: string,
    id: string,
    paymentId: string,
    signature: string,
  ) {
    const s = await subscription(shopId, id);
    if (!valid(keys(env).checkout, paymentId + "|" + s.providerId, signature))
      throw new InvalidSignature();
    await db.subscriptions.updateOne(
      { _id: id, mode, shopId },
      { $set: { checkoutVerified: true } },
    );
    return reconcile(db, env, shopId, id);
  }
  async function modify(shopId: string, id: string, planId?: string) {
    const s = await subscription(shopId, id);
    const filter = { _id: id, shopId, mode, revision: s.revision, open: true };
    if (s.status === "completed" || s.cancelAtEnd || (s.pendingPlan && planId))
      throw new Conflict();
    if (planId) {
      if (
        s.status !== "active" ||
        s.planId === planId ||
        (await owner(shopId)).status !== "active"
      )
        throw new Conflict();
      const p = await activePlan(planId);
      await api.change(s.providerId, p.razorpayPlanId);
      if (
        !(
          await db.subscriptions.updateOne(filter, {
            $set: { pendingPlan: planId },
            $inc: { revision: 1 },
          })
        ).matchedCount
      )
        throw new Conflict();
    } else {
      const end = s.status === "active";
      await api.cancel(s.providerId, end, shopId);
      if (end)
        await db.subscriptions.updateOne(
          { _id: id, shopId, mode, open: true },
          {
            $set: { cancelAtEnd: true },
            $inc: { revision: 1 },
          },
        );
    }
    await db.transaction((session) =>
      db.record(
        session,
        shopId,
        user._id,
        planId ? "billing.change" : "billing.cancel",
        planId ?? id,
      ),
    );
    return reconcile(db, env, shopId, id);
  }
  async function mock(
    shopId: string,
    id: string,
    action: Parameters<typeof simulate>[3],
  ) {
    const s = await subscription(shopId, id);
    return simulate(db, env, s, action);
  }
  async function report(shopId?: string, page = 1) {
    const shop = shopId ? await owner(shopId) : undefined;
    if (!shopId) admin();
    const scope = { mode, ...(shopId ? { shopId } : {}) };
    const plans = await db.plans
      .find({ mode })
      .sort({ createdAt: -1 })
      .toArray();
    const history = await db.payments
      .find(scope)
      .sort({ created_at: -1, _id: 1 })
      .skip((page - 1) * 25)
      .limit(25)
      .toArray();
    const pending = await db.billingEvents.countDocuments({
      ...scope,
      processed: false,
    });
    if (shop)
      return {
        mode,
        live: env.RAZORPAY_MODE === "live",
        key: mode === "razorpay" ? env.RAZORPAY_KEY_ID : undefined,
        plans,
        history,
        pending,
        override:
          shop.override?.mode === mode && shop.override.until > new Date()
            ? shop.override.until
            : undefined,
        subscription: await db.subscriptions.findOne(scope, {
          sort: { open: -1, createdAt: -1 },
        }),
      };
    const shops = await db.shops
      .find({}, { projection: { name: 1 } })
      .toArray();
    const subs = await db.subscriptions.find({ mode }).toArray();
    const active = subs.filter(
      (s) => s.status === "active" && s.accessUntil > new Date(),
    );
    const distribution = plans.map((p) => ({
      plan: p._id,
      active: active.filter((s) => s.planId === p._id).length,
      price: p.priceInPaise,
    }));
    const totals = await db.payments
      .aggregate<{
        _id: { month: string; plan: string };
        collected: number;
        successful: number;
        failed: number;
      }>([
        { $match: { mode } },
        {
          $group: {
            _id: {
              month: {
                $dateToString: {
                  date: { $toDate: { $multiply: ["$created_at", 1000] } },
                  format: "%Y-%m",
                },
              },
              plan: "$planId",
            },
            collected: {
              $sum: {
                $cond: [
                  { $eq: ["$status", "captured"] },
                  { $subtract: ["$amount", "$amount_refunded"] },
                  0,
                ],
              },
            },
            successful: {
              $sum: { $cond: [{ $eq: ["$status", "captured"] }, 1, 0] },
            },
            failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
          },
        },
        { $sort: { "_id.month": -1 } },
      ])
      .toArray();
    return {
      mode,
      live: env.RAZORPAY_MODE === "live",
      plans,
      shops,
      history,
      pending,
      distribution,
      totals,
      stats: {
        shops: shops.length,
        active: active.length,
        mrr: distribution.reduce((sum, p) => sum + p.active * p.price, 0),
        collected: totals.reduce((sum, t) => sum + t.collected, 0),
        successful: totals.reduce((sum, t) => sum + t.successful, 0),
        failed: totals.reduce((sum, t) => sum + t.failed, 0),
        pending: subs.filter((s) =>
          ["creating", "created", "pending", "authenticated"].includes(
            s.status,
          ),
        ).length,
        cancelled: subs.filter((s) => s.status === "cancelled").length,
        syncErrors: subs.filter((s) => s.syncError).length,
      },
    };
  }
  return {
    report,
    createPlan,
    archive,
    override,
    subscribe,
    verify,
    modify,
    mock,
  };
}
