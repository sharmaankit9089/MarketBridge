import { it, expect, vi } from "vitest";
import { parseEnv } from "@mb/config";
import {
  access,
  day,
  RazorpayPaymentProvider,
} from "../../packages/billing/src/index.js";
import type { Subscription, Snapshot } from "@mb/database";
it("does not extend grace on repeated failed renewals", () => {
  const end = new Date("2026-01-01T00:00:00Z");
  const s = { periodEnd: end, accessUntil: end } as Subscription;
  const state = { status: "pending" } as Snapshot;
  expect(access(s, state, 3, new Date(+end + 10 * day)).getTime()).toBe(
    +end + 3 * day,
  );
  expect(access(s, state, 0, end)).toEqual(end);
  expect(access(s, { ...state, status: "expired" }, 3, end).getTime()).toBe(0);
});
it("uses subscription checkout REST contracts with an isolated test transport", async () => {
  const env = parseEnv({
    PAYMENT_PROVIDER_MODE: "razorpay",
    RAZORPAY_KEY_ID: "rzp_test_fixture",
    RAZORPAY_KEY_SECRET: "demo",
    RAZORPAY_WEBHOOK_SECRET: "fixture",
  });
  const api = new RazorpayPaymentProvider(env);
  const responses = [
    { id: "plan_demo" },
    {
      id: "sub_demo",
      plan_id: "plan_demo",
      status: "created",
      current_start: null,
      current_end: null,
      charge_at: null,
      paid_count: 0,
      total_count: 12,
    },
    {},
    {},
  ];
  const calls: { url: string; body: unknown; method?: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, opts: RequestInit) => {
    calls.push({
      url,
      body: JSON.parse(String(opts.body)),
      method: opts.method,
    });
    return Response.json(responses.shift());
  });
  try {
    await api.plan({
      name: "Trial",
      priceInPaise: 29900,
      description: "Monthly",
    });
    await api.create("plan_demo", "shop", "local");
    await api.change("sub_demo", "plan_growth");
    await api.cancel("sub_demo", true);
    expect(calls[0]?.body).toMatchObject({
      period: "monthly",
      interval: 1,
      item: { amount: 29900, currency: "INR" },
    });
    expect(calls[1]?.body).toMatchObject({
      plan_id: "plan_demo",
      total_count: 12,
    });
    expect(calls[2]).toMatchObject({
      method: "PATCH",
      body: { schedule_change_at: "cycle_end" },
    });
    expect(calls[3]?.body).toEqual({ cancel_at_cycle_end: true });
  } finally {
    vi.unstubAllGlobals();
  }
});
it("rejects live or incomplete credentials", () => {
  expect(() => parseEnv({ PAYMENT_PROVIDER_MODE: "razorpay" })).toThrow();
  expect(() => parseEnv({ RAZORPAY_MODE: "live" })).toThrow();
  expect(() => parseEnv({ ALLOW_LIVE_PAYMENTS: "true" })).toThrow();
});
