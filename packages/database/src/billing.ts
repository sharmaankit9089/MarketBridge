import type { Connection } from "mongoose";
export type Limits = {
  features: string[];
  customerLimit: number;
  staffLimit: number;
  campaignEntitlements: boolean;
};
export type Grant = {
  subscriptionId: string;
  until: Date;
  limits: Limits;
  mode: BillingMode;
};
export type BillingMode = "mock" | "razorpay";
export type Plan = Limits & {
  _id: string;
  name: string;
  description: string;
  priceInPaise: number;
  currency: "INR";
  billingInterval: "monthly";
  razorpayPlanId: string;
  version: number;
  status: "active" | "archived";
  mode: BillingMode;
  createdAt: Date;
  updatedAt: Date;
};
export type Snapshot = {
  id: string;
  plan_id: string;
  status:
    | "created"
    | "authenticated"
    | "active"
    | "pending"
    | "halted"
    | "cancelled"
    | "completed"
    | "expired"
    | "paused";
  current_start: number | null;
  current_end: number | null;
  charge_at: number | null;
  paid_count: number;
  total_count: number;
};
export type Charge = {
  id: string;
  amount: number;
  currency: "INR";
  status: "captured" | "failed" | "refunded";
  invoice_id: string | null;
  created_at: number;
  amount_refunded: number;
};
export type Subscription = {
  _id: string;
  shopId: string;
  mode: BillingMode;
  planId: string;
  providerId?: string;
  open: boolean;
  status: Snapshot["status"] | "creating" | "rejected";
  periodStart?: Date;
  periodEnd?: Date;
  nextCharge?: Date;
  failureAt?: Date;
  pendingPlan?: string;
  cancelAtEnd?: boolean;
  accessUntil: Date;
  createdAt: Date;
  checkedAt: Date;
  revision: number;
  checkoutVerified?: boolean;
  syncError?: boolean;
};
export type Payment = Charge & {
  _id: string;
  shopId: string;
  subscriptionId: string;
  planId: string;
  mode: BillingMode;
};
export type BillingEvent = {
  _id: string;
  shopId: string;
  subscriptionId: string;
  event: string;
  planRef?: string;
  charge?: Charge;
  createdAt: Date;
  processed: boolean;
  mode: BillingMode;
};
export function billingStore(connection: Connection) {
  const db = connection.db!;
  const plans = db.collection<Plan>("plans"),
    subscriptions = db.collection<Subscription>("subscriptions"),
    payments = db.collection<Payment>("payments"),
    billingEvents = db.collection<BillingEvent>("billingEvents"),
    simulator = db.collection<Snapshot & { _id: string; shopId: string }>(
      "mockSubscriptions",
    );
  async function initBilling() {
    await Promise.all([
      plans.createIndex({ mode: 1, name: 1, version: 1 }, { unique: true }),
      plans.createIndex({ mode: 1, razorpayPlanId: 1 }, { unique: true }),
      subscriptions.createIndex(
        { shopId: 1, mode: 1 },
        { unique: true, partialFilterExpression: { open: true } },
      ),
      subscriptions.createIndex(
        { mode: 1, providerId: 1 },
        {
          unique: true,
          partialFilterExpression: { providerId: { $type: "string" } },
        },
      ),
      subscriptions.createIndex({ mode: 1, open: 1, checkedAt: 1 }),
      payments.createIndex({ shopId: 1, created_at: -1 }),
      billingEvents.createIndex({ mode: 1, processed: 1, createdAt: 1 }),
    ]);
  }
  return {
    plans,
    subscriptions,
    payments,
    billingEvents,
    simulator,
    initBilling,
  };
}
