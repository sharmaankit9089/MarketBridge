import { allowed } from "@mb/billing";
import type { Settings } from "@mb/config";
import type { Accounts, Shop, Staff } from "@mb/database";
import { HttpError } from "../../error.js";

export interface Entitlements {
  permits(shop: Shop, permission: Staff["permissions"][number]): boolean;
}
export function entitlements(
  mode: Settings["NODE_ENV"],
  billing: Settings["PAYMENT_PROVIDER_MODE"] = "mock",
): Entitlements {
  return {
    permits: (shop, permission) =>
      allowed(shop, permission, {
        NODE_ENV: mode,
        PAYMENT_PROVIDER_MODE: billing,
      }),
  };
}
export async function requireCampaignAccess(
  store: Accounts,
  userId: string,
  shopId: string,
  policy: Entitlements,
) {
  const active = await store.users.findOne(
    { _id: userId, status: "active" },
    { projection: { _id: 1 } },
  );
  if (!active) throw new HttpError(403, "FORBIDDEN", "Campaign access denied");
  const membership = await store.membership(shopId, userId);
  if (
    !membership ||
    !policy.permits(membership.shop, "campaigns") ||
    (membership.role !== "SHOP_OWNER" &&
      !membership.permissions.includes("campaigns"))
  )
    throw new HttpError(403, "FORBIDDEN", "Campaign access denied");
}
export function onboarding(shop: Shop, qrReady = false) {
  return [
    { name: "Email verified", done: true },
    { name: "Business profile", done: true },
    { name: "Shop approval", done: shop.status === "active" },
    {
      name: "Monthly subscription",
      done: shop.subscriptionStatus === "active",
    },
    {
      name: "WhatsApp connection",
      done: shop.integrationStatus === "connected",
    },
    { name: "QR code", done: qrReady },
  ];
}
