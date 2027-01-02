import { allowed } from "@mb/billing";
import type { Settings } from "@mb/config";
import type { Accounts, Account } from "@mb/database";
import { HttpError } from "../../error.js";
export function dashboard(db: Accounts, env: Settings) {
  const modes = {
    billing: env.PAYMENT_PROVIDER_MODE,
    whatsapp: env.WHATSAPP_PROVIDER_MODE,
    email: env.EMAIL_PROVIDER_MODE,
  };
  const denied = () =>
    new HttpError(403, "FORBIDDEN", "Dashboard access denied");
  const pricing = async () => ({
    mode: modes.billing,
    live: env.RAZORPAY_MODE === "live",
    plans: await db.plans
      .find(
        { mode: modes.billing, status: "active" },
        {
          projection: {
            name: 1,
            description: 1,
            priceInPaise: 1,
            features: 1,
            campaignEntitlements: 1,
            customerLimit: 1,
            staffLimit: 1,
          },
        },
      )
      .sort({ priceInPaise: 1 })
      .toArray(),
  });
  async function overview(user: Account, shopId: string) {
    const m = await db.membership(shopId, user._id);
    if (
      !m ||
      (m.role !== "SHOP_OWNER" &&
        (!m.permissions.includes("analytics") ||
          !allowed(m.shop, "analytics", env)))
    )
      throw denied();
    const scope = { shopId },
      since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - 29);
    const [
      customers,
      subscribed,
      optedOut,
      growth,
      scans,
      active,
      delivered,
      failed,
      recent,
      events,
      connection,
    ] = await Promise.all([
      db.customers.countDocuments(scope),
      db.customers.countDocuments({
        ...scope,
        consentStatus: "subscribed",
        marketingConsent: true,
      }),
      db.customers.countDocuments({ ...scope, consentStatus: "opted_out" }),
      db.customers
        .aggregate<{ _id: string; count: number }>([
          { $match: { shopId, createdAt: { $gte: since } } },
          {
            $group: {
              _id: {
                $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
              },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      db.qr
        .aggregate<{ total: number }>([
          { $match: scope },
          { $group: { _id: null, total: { $sum: "$scans" } } },
        ])
        .toArray(),
      db.campaigns.countDocuments({
        ...scope,
        status: { $in: ["QUEUED", "SCHEDULED", "PROCESSING"] },
      }),
      db.recipients.countDocuments({
        ...scope,
        status: { $in: ["DELIVERED", "READ"] },
      }),
      db.recipients.countDocuments({ ...scope, status: "FAILED" }),
      db.campaigns
        .find(scope, {
          projection: { name: 1, status: 1, eligible: 1, runAt: 1 },
        })
        .sort({ createdAt: -1 })
        .limit(5)
        .toArray(),
      db.audit
        .find(scope, { projection: { action: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .limit(8)
        .toArray(),
      db.whatsapp.findOne(
        { shopId, mode: modes.whatsapp },
        { projection: { status: 1, displayPhoneNumber: 1 } },
      ),
    ]);
    const days = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(+since + 86400000 * i).toISOString().slice(0, 10);
      return { date, count: growth.find((x) => x._id === date)?.count ?? 0 };
    });
    return {
      modes,
      metrics: {
        "Total customers": customers,
        "New in 30 days": days.reduce((n, d) => n + d.count, 0),
        Subscribed: subscribed,
        "Opted out": optedOut,
        "QR scans": scans[0]?.total ?? 0,
        "Active campaigns": active,
        Delivered: delivered,
        Failed: failed,
      },
      days,
      recent,
      events,
      connection: connection?.status ?? "disconnected",
      subscription:
        m.shop.billing?.mode === modes.billing &&
        m.shop.billing.until > new Date()
          ? "active"
          : "inactive",
    };
  }
  async function platform(
    user: Account,
    tab: "overview" | "campaigns" | "integrations" | "subscriptions",
    page: number,
  ) {
    if (user.role !== "SUPER_ADMIN") throw denied();
    const offset = (page - 1) * 25;
    const [shops, approved, connected, campaigns, errors, tickets] =
      await Promise.all([
        db.shops.countDocuments(),
        db.shops.countDocuments({ status: "active" }),
        db.whatsapp.countDocuments({
          mode: modes.whatsapp,
          status: "connected",
        }),
        db.campaigns.countDocuments(),
        db.events.countDocuments({ state: "failed" }),
        db.support.countDocuments({ status: "open" }),
      ]);
    const rows =
      tab === "campaigns"
        ? await db.campaigns
            .find(
              {},
              {
                projection: {
                  shopId: 1,
                  name: 1,
                  status: 1,
                  eligible: 1,
                  runAt: 1,
                },
              },
            )
            .sort({ createdAt: -1 })
            .skip(offset)
            .limit(25)
            .toArray()
        : tab === "integrations"
          ? await db.whatsapp
              .find(
                { mode: modes.whatsapp },
                {
                  projection: {
                    shopId: 1,
                    status: 1,
                    checkedAt: 1,
                    quality: 1,
                  },
                },
              )
              .sort({ checkedAt: -1 })
              .skip(offset)
              .limit(25)
              .toArray()
          : tab === "subscriptions"
            ? await db.subscriptions
                .find(
                  { mode: modes.billing },
                  {
                    projection: {
                      shopId: 1,
                      status: 1,
                      planId: 1,
                      checkedAt: 1,
                      syncError: 1,
                    },
                  },
                )
                .sort({ createdAt: -1 })
                .skip(offset)
                .limit(25)
                .toArray()
            : [];
    const names = await db.shops
      .find(
        { _id: { $in: rows.map((r) => r.shopId) } },
        { projection: { name: 1 } },
      )
      .toArray();
    const plans =
      tab === "subscriptions"
        ? await db.plans
            .find(
              { mode: modes.billing },
              { projection: { name: 1, version: 1 } },
            )
            .toArray()
        : [];
    return {
      modes,
      metrics: {
        Businesses: shops,
        Approved: approved,
        Connected: connected,
        Campaigns: campaigns,
        "Webhook failures": errors,
        "Open tickets": tickets,
      },
      settings: {
        "Shop approval": env.SHOP_APPROVAL_REQUIRED ? "Required" : "Automatic",
        "Grace period": env.SUBSCRIPTION_GRACE_PERIOD_DAYS + " days",
        "Monthly cycles": String(env.SUBSCRIPTION_TOTAL_COUNT),
        "Daily message limit": String(env.CAMPAIGN_DAILY_LIMIT),
      },
      rows: rows.map((r) => {
        const p =
          "planId" in r ? plans.find((t) => t._id === r.planId) : undefined;
        return {
          id: r._id,
          business:
            names.find((n) => n._id === r.shopId)?.name ?? "Unknown business",
          status: r.status,
          at: "runAt" in r ? r.runAt : r.checkedAt,
          summary:
            "eligible" in r
              ? r.name + " · " + r.eligible + " eligible"
              : "planId" in r
                ? (p ? p.name + " v" + p.version : "Plan unavailable") +
                  (r.syncError ? " · Check reconciliation" : "")
                : (r.quality ?? "Quality unavailable"),
        };
      }),
    };
  }
  return { pricing, overview, platform };
}
