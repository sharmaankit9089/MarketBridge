import type { Settings } from "@mb/config";
import type { Accounts, Shop, Staff } from "@mb/database";
import { HttpError } from "../../error.js";

export interface Entitlements {
  permits(shop: Shop, permission: Staff["permissions"][number]): boolean;
}
export function entitlements(mode: Settings["NODE_ENV"]): Entitlements {
  // Development grants features without creating a fictitious paid subscription.
  const development = mode === "development" || mode === "test";
  return {
    permits: (shop, permission) =>
      shop.status === "active" &&
      (permission === "profile" ||
        shop.subscriptionStatus === "active" ||
        development),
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
export function onboarding(shop: Shop) {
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
    { name: "QR code", done: shop.onboardingStatus === "ready" },
  ];
}
