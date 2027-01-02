import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Settings } from "@mb/config";
import type { Accounts, Plan, Snapshot, Charge } from "@mb/database";
export const ref = z.string().regex(/^[a-z]+_[a-zA-Z0-9]+$/);
const epoch = z.number().int().nonnegative();
const snapshot = z.object({
  id: ref,
  plan_id: ref,
  status: z.enum([
    "created",
    "authenticated",
    "active",
    "pending",
    "halted",
    "cancelled",
    "completed",
    "expired",
    "paused",
  ]),
  current_start: epoch.nullable(),
  current_end: epoch.nullable(),
  charge_at: epoch.nullable(),
  paid_count: epoch,
  total_count: epoch,
});
export const charge = z.object({
  id: ref,
  amount: epoch,
  currency: z.literal("INR"),
  status: z.enum(["captured", "failed", "refunded"]),
  invoice_id: ref.nullable(),
  created_at: epoch,
  amount_refunded: epoch.default(0),
});
export const mockId = (prefix: string) =>
  prefix + "_" + randomUUID().replaceAll("-", "");
export function sign(secret: string, data: Buffer | string) {
  return createHmac("sha256", secret).update(data).digest("hex");
}
export function valid(secret: string, data: Buffer | string, sig: string) {
  return (
    /^[a-f0-9]{64}$/.test(sig) &&
    timingSafeEqual(
      Buffer.from(sign(secret, data), "hex"),
      Buffer.from(sig, "hex"),
    )
  );
}
export function keys(env: Settings) {
  return env.PAYMENT_PROVIDER_MODE === "mock"
    ? {
        checkout: sign(env.DATA_ENCRYPTION_KEY, "mock-checkout"),
        hook: sign(env.DATA_ENCRYPTION_KEY, "mock-razorpay-hook"),
      }
    : {
        checkout: env.RAZORPAY_KEY_SECRET!,
        hook: env.RAZORPAY_WEBHOOK_SECRET!,
      };
}
type Item = Pick<Plan, "name" | "description" | "priceInPaise">;
export interface PaymentProvider {
  plan(input: Item): Promise<string>;
  create(plan: string, shop: string, local: string): Promise<Snapshot>;
  fetch(id: string, shop: string): Promise<Snapshot>;
  change(id: string, plan: string): Promise<void>;
  cancel(id: string, end: boolean, shop: string): Promise<void>;
  charges(id: string): Promise<Charge[]>;
}
export class ProviderError extends Error {}
export class RejectedRequest extends ProviderError {}
export class RazorpayPaymentProvider implements PaymentProvider {
  constructor(private env: Settings) {
    if (
      env.PAYMENT_PROVIDER_MODE !== "razorpay" ||
      !env.RAZORPAY_KEY_ID?.startsWith("rzp_" + env.RAZORPAY_MODE + "_") ||
      (env.RAZORPAY_MODE === "live" &&
        (env.NODE_ENV !== "production" || env.ALLOW_LIVE_PAYMENTS !== "true"))
    )
      throw new ProviderError();
  }
  private async call(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
  ): Promise<unknown> {
    const auth = Buffer.from(
      this.env.RAZORPAY_KEY_ID + ":" + this.env.RAZORPAY_KEY_SECRET,
    ).toString("base64");
    const r = await fetch("https://api.razorpay.com/v1/" + path, {
      method,
      headers: {
        Authorization: "Basic " + auth,
        "Content-Type": "application/json",
      },
      redirect: "error",
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    }).catch(() => {
      throw new ProviderError();
    });
    if ([400, 401, 403, 404, 422].includes(r.status))
      throw new RejectedRequest();
    if (!r.ok) throw new ProviderError();
    return r.json();
  }
  async plan(p: Item) {
    return z.object({ id: ref }).parse(
      await this.call("plans", {
        period: "monthly",
        interval: 1,
        item: {
          name: p.name,
          description: p.description,
          amount: p.priceInPaise,
          currency: "INR",
        },
      }),
    ).id;
  }
  async create(plan: string, shop: string, local: string) {
    return snapshot.parse(
      await this.call("subscriptions", {
        plan_id: plan,
        total_count: this.env.SUBSCRIPTION_TOTAL_COUNT,
        quantity: 1,
        customer_notify: 0,
        notes: { shopId: shop, reference: local },
      }),
    );
  }
  async fetch(id: string) {
    return snapshot.parse(await this.call("subscriptions/" + ref.parse(id)));
  }
  async change(id: string, plan: string) {
    await this.call(
      "subscriptions/" + ref.parse(id),
      { plan_id: plan, schedule_change_at: "cycle_end" },
      "PATCH",
    );
  }
  async cancel(id: string, end: boolean) {
    await this.call("subscriptions/" + ref.parse(id) + "/cancel", {
      cancel_at_cycle_end: end,
    });
  }
  async charges(id: string) {
    const payments: Charge[] = [];
    for (let skip = 0; skip < 200; skip += 50) {
      const invoices = z
        .object({
          items: z.array(
            z.object({
              subscription_id: ref,
              payment_id: ref.nullable(),
              id: ref,
              status: z.string(),
            }),
          ),
        })
        .parse(
          await this.call(
            "invoices?subscription_id=" +
              ref.parse(id) +
              "&count=50&skip=" +
              skip,
          ),
        );
      for (const inv of invoices.items) {
        if (
          inv.subscription_id !== id ||
          !inv.payment_id ||
          inv.status !== "paid"
        )
          continue;
        const payment = charge.parse(
          await this.call("payments/" + inv.payment_id),
        );
        if (payment.invoice_id !== inv.id || payment.id !== inv.payment_id)
          throw new ProviderError();
        payments.push(payment);
      }
      if (invoices.items.length < 50) break;
    }
    return payments;
  }
}
export class MockPaymentProvider implements PaymentProvider {
  constructor(
    private db: Accounts,
    private env: Settings,
  ) {
    if (env.PAYMENT_PROVIDER_MODE !== "mock" || env.NODE_ENV === "production")
      throw new ProviderError();
  }
  async plan() {
    return mockId("plan");
  }
  async create(plan_id: string, shopId: string) {
    const id = mockId("sub");
    const state: Snapshot = {
      id,
      plan_id,
      status: "created",
      current_start: null,
      current_end: null,
      charge_at: null,
      paid_count: 0,
      total_count: this.env.SUBSCRIPTION_TOTAL_COUNT,
    };
    await this.db.simulator.insertOne({ ...state, _id: id, shopId });
    return state;
  }
  async fetch(id: string, shopId: string) {
    return snapshot.parse(await this.db.simulator.findOne({ _id: id, shopId }));
  }
  async change() {
    /* The simulator applies the pending plan at renewal. */
  }
  async cancel(id: string, end: boolean, shopId: string) {
    if (!end)
      await this.db.simulator.updateOne(
        { _id: id, shopId },
        { $set: { status: "cancelled", charge_at: null } },
      );
  }
  async charges() {
    return [];
  }
}
export function provider(db: Accounts, env: Settings): PaymentProvider {
  return env.PAYMENT_PROVIDER_MODE === "mock"
    ? new MockPaymentProvider(db, env)
    : new RazorpayPaymentProvider(env);
}
