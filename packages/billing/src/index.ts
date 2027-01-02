export * from "./provider.js";
import type {
  Accounts,
  Shop,
  Subscription,
  Snapshot,
  Plan,
  BillingMode,
  Charge,
  BillingEvent,
  MailKind,
} from "@mb/database";
import { digest } from "@mb/database";
import type { Settings } from "@mb/config";
import { z } from "zod";
import {
  charge,
  ref,
  keys,
  valid,
  provider,
  sign,
  mockId,
} from "./provider.js";
export const day = 86400000;
export function limits(shop: Shop, mode: BillingMode, now = new Date()) {
  if (shop.status !== "active") return null;
  if (shop.override?.mode === mode && shop.override.until > now)
    return shop.override.limits;
  if (shop.billing?.mode === mode && shop.billing.until > now)
    return shop.billing.limits;
  return null;
}
export function allowed(
  shop: Shop,
  permission: string,
  env: Pick<Settings, "NODE_ENV" | "PAYMENT_PROVIDER_MODE">,
) {
  if (shop.status !== "active") return false;
  if (permission === "profile") return true;
  const l = limits(shop, env.PAYMENT_PROVIDER_MODE);
  if (
    !l ||
    (env.NODE_ENV === "production" && env.PAYMENT_PROVIDER_MODE === "mock")
  )
    return false;
  return permission === "campaigns"
    ? l.campaignEntitlements
    : l.features.includes(permission);
}
export function planLimits(p: Plan) {
  const { features, staffLimit, customerLimit, campaignEntitlements } = p;
  return { features, staffLimit, customerLimit, campaignEntitlements };
}
export const hook = z.object({
  event: z.string(),
  payload: z.object({
    subscription: z
      .object({ entity: z.object({ id: ref, plan_id: ref }) })
      .optional(),
    payment: z.object({ entity: z.unknown() }).optional(),
  }),
});
export class InvalidSignature extends Error {}
export class Conflict extends Error {}
export async function receive(
  db: Accounts,
  env: Settings,
  raw: Buffer,
  sig: string,
  id: string,
) {
  if (!valid(keys(env).hook, raw, sig)) throw new InvalidSignature();
  const data = hook.parse(JSON.parse(raw.toString("utf8")));
  const source = data.payload.subscription?.entity;
  if (
    !source ||
    !/^subscription\.(authenticated|activated|charged|completed|updated|pending|halted|cancelled|paused|resumed)$/.test(
      data.event,
    )
  )
    return;
  const mode = env.PAYMENT_PROVIDER_MODE;
  const s = await db.subscriptions.findOne({ mode, providerId: source.id });
  if (!s) throw new Conflict();
  const p = charge.safeParse(data.payload.payment?.entity);
  const event: BillingEvent = {
    _id: digest(mode + "-" + (id || digest(raw.toString()))),
    mode,
    event: data.event,
    shopId: s.shopId,
    subscriptionId: s._id,
    createdAt: new Date(),
    processed: false,
    planRef: source.plan_id,
    ...(p.success && data.event !== "subscription.authenticated"
      ? { charge: p.data }
      : {}),
  };
  await db.billingEvents.updateOne(
    { _id: event._id, shopId: s.shopId },
    { $setOnInsert: event },
    { upsert: true },
  );
  return event;
}
export function access(
  s: Subscription,
  state: Snapshot,
  days: number,
  now: Date,
) {
  const end = new Date((state.current_end ?? 0) * 1000);
  if (state.status === "active" && state.paid_count > 0) return end;
  if (state.status === "completed" && state.paid_count > 0) return end;
  if (
    ["pending", "halted"].includes(state.status) &&
    s.periodEnd &&
    s.accessUntil.getTime() > 0
  ) {
    const failure =
      s.failureAt ?? new Date(Math.min(now.getTime(), s.periodEnd.getTime()));
    return new Date(
      Math.max(s.periodEnd.getTime(), failure.getTime() + days * day),
    );
  }
  return new Date(0);
}
export async function reconcile(
  db: Accounts,
  env: Settings,
  shopId: string,
  subscriptionId: string,
  eventId?: string,
  recover = false,
) {
  const mode = env.PAYMENT_PROVIDER_MODE,
    scope = { shopId, mode },
    filter = { ...scope, _id: subscriptionId };
  const s = await db.subscriptions.findOne(filter);
  if (!s?.providerId) throw new Conflict();
  const event = eventId
    ? await db.billingEvents.findOne({
        ...scope,
        _id: eventId,
        subscriptionId,
        processed: false,
      })
    : null;
  if (eventId && !event) return;
  const api = provider(db, env);
  const state = await api.fetch(s.providerId, shopId);
  if (state.id !== s.providerId) throw new Conflict();
  const plan = await db.plans.findOne({ mode, razorpayPlanId: state.plan_id });
  if (!plan) throw new Conflict();
  const charges: Charge[] = recover ? await api.charges(state.id) : [];
  if (event?.charge) charges.push(event.charge);
  const now = new Date(),
    until = access(s, state, env.SUBSCRIPTION_GRACE_PERIOD_DAYS, now);
  const terminal = ["cancelled", "expired", "completed"].includes(state.status);
  const failing = ["pending", "halted"].includes(state.status);
  const next: Subscription = {
    ...s,
    revision: s.revision + 1,
    status: state.status,
    planId: plan._id,
    open: !terminal || until > now,
    checkedAt: now,
    accessUntil: until,
    syncError: false,
  };
  if (state.current_start)
    next.periodStart = new Date(state.current_start * 1000);
  if (state.current_end && !failing)
    next.periodEnd = new Date(state.current_end * 1000);
  if (state.charge_at && !terminal && !s.cancelAtEnd)
    next.nextCharge = new Date(state.charge_at * 1000);
  else delete next.nextCharge;
  if (next.pendingPlan === next.planId || terminal || s.cancelAtEnd)
    delete next.pendingPlan;
  if (terminal) delete next.cancelAtEnd;
  if (failing)
    next.failureAt ??= new Date(
      Math.min(now.getTime(), s.periodEnd?.getTime() ?? Infinity),
    );
  else delete next.failureAt;
  await db.transaction(async (session) => {
    const shop = await db.shops.findOne({ _id: shopId }, { session });
    if (!shop) throw new Conflict();
    if (
      !(
        await db.subscriptions.replaceOne(
          { ...filter, revision: s.revision },
          next,
          { session },
        )
      ).matchedCount
    )
      throw new Conflict();
    const notify = async (kind: MailKind, key: string) => {
      const _id = digest(shopId + subscriptionId + kind + key);
      await db.mail.updateOne(
        { _id },
        {
          $setOnInsert: {
            userId: shop.ownerId,
            kind,
            status: "pending",
            createdAt: now,
          },
        },
        { session, upsert: true },
      );
    };
    if (s.open && shop.billing?.subscriptionId === subscriptionId) {
      await db.shops.updateOne(
        { _id: shopId, "billing.subscriptionId": subscriptionId },
        {
          $set: {
            subscriptionStatus: until > now ? "active" : "inactive",
            billing: { mode, subscriptionId, limits: planLimits(plan), until },
          },
        },
        { session },
      );
      if (state.status === "active" && until > now)
        await notify("subscription", "first");
      if (state.status === "cancelled") await notify("cancelled", "end");
      if (failing) await notify("failed", String(next.failureAt?.getTime()));
      if (
        until > now &&
        until.getTime() - now.getTime() <= 3 * day &&
        (state.paid_count >= state.total_count ||
          s.cancelAtEnd ||
          failing ||
          terminal)
      )
        await notify("expiry", until.toISOString());
    }
    for (const p of charges) {
      const _id = mode + "-" + p.id;
      const prior = await db.payments.findOne(
        { ...scope, _id, subscriptionId },
        { session },
      );
      if (
        prior &&
        (prior.status === "refunded" ||
          (prior.status === "captured" && p.status === "failed") ||
          prior.amount_refunded > p.amount_refunded)
      )
        continue;
      const chargePlan =
        event?.charge?.id === p.id && event.planRef
          ? await db.plans.findOne(
              { mode, razorpayPlanId: event.planRef },
              { session },
            )
          : null;
      const planId = chargePlan?._id ?? prior?.planId ?? plan._id;
      await db.payments.replaceOne(
        { ...scope, _id, subscriptionId },
        { ...p, ...scope, subscriptionId, planId },
        { session, upsert: true },
      );
      if (p.status === "captured") await notify("paid", p.id);
      if (
        p.status === "failed" &&
        !failing &&
        !prior &&
        state.status !== "active"
      )
        await notify("failed", p.id);
    }
    if (event)
      await db.billingEvents.updateOne(
        { ...scope, _id: event._id },
        { $set: { processed: true } },
        { session },
      );
  });
  return next;
}
export async function simulate(
  db: Accounts,
  env: Settings,
  s: Subscription,
  action: "activate" | "renew" | "fail" | "expire",
) {
  if (env.PAYMENT_PROVIDER_MODE !== "mock" || !s.providerId || !s.open)
    throw new Conflict();
  const shopId = s.shopId,
    id = s.providerId;
  const previous = await provider(db, env).fetch(id, shopId);
  const now = Math.floor(Date.now() / 1000);
  const cancelled = s.cancelAtEnd && action === "renew",
    success = !cancelled && (action === "activate" || action === "renew");
  if (
    action === "activate"
      ? previous.status !== "created"
      : !["active", "pending", "halted"].includes(previous.status)
  )
    throw new Conflict();
  const plan = await db.plans.findOne({
    _id: success && s.pendingPlan ? s.pendingPlan : s.planId,
    mode: "mock",
  });
  if (!plan) throw new Conflict();
  const start = previous.current_end ?? now;
  const date = new Date(start * 1000),
    d = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 1, 1);
  date.setUTCDate(
    Math.min(
      d,
      new Date(
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  const end = Math.floor(date.getTime() / 1000);
  const completed = success && previous.paid_count + 1 >= previous.total_count;
  const state: Snapshot = {
    ...previous,
    plan_id: plan.razorpayPlanId,
    status: cancelled
      ? "cancelled"
      : success
        ? completed
          ? "completed"
          : "active"
        : action === "fail"
          ? "pending"
          : "expired",
    ...(success
      ? {
          current_start: start,
          current_end: end,
          charge_at: end,
          paid_count: previous.paid_count + 1,
        }
      : {}),
  };
  const payment = {
    id: mockId("pay"),
    amount: plan.priceInPaise,
    currency: "INR",
    status: success ? "captured" : "failed",
    invoice_id: mockId("inv"),
    created_at: now,
  };
  const raw = Buffer.from(
    JSON.stringify({
      event:
        "subscription." +
        (success
          ? "charged"
          : state.status === "expired"
            ? "completed"
            : state.status),
      payload: {
        subscription: { entity: state },
        ...(success || action === "fail"
          ? { payment: { entity: payment } }
          : {}),
      },
    }),
  );
  if (
    !(
      await db.simulator.updateOne(
        {
          _id: id,
          shopId,
          paid_count: previous.paid_count,
          status: previous.status,
        },
        { $set: state },
      )
    ).matchedCount
  )
    throw new Conflict();
  const e = await receive(db, env, raw, sign(keys(env).hook, raw), payment.id);
  return reconcile(db, env, shopId, s._id, e?._id);
}
