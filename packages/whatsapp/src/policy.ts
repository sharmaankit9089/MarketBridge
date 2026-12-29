import { vault, type Settings } from "@mb/config";
import type { WhatsAppAccount, MessageTemplate, Customer } from "@mb/database";

export function credentials(a: WhatsAppAccount, key: string) {
  return {
    wabaId: a.wabaId,
    phoneNumberId: a.phoneNumberId,
    token: vault(key).open(
      a.encryptedToken,
      ["whatsapp", a.mode, a.shopId, a.wabaId, a.phoneNumberId].join(":"),
    ),
  };
}
export function serviceOpen(last: Date | undefined, now = new Date()) {
  return !!last && +now >= +last && +now - +last < 86400000;
}
export function eligible(template: MessageTemplate, now = new Date()) {
  return (
    template.category === "MARKETING" &&
    template.status === "APPROVED" &&
    !!template.providerId &&
    template.supported &&
    !!template.syncedAt &&
    +now >= +template.syncedAt &&
    +now - +template.syncedAt < 86400000
  );
}
export function messagePolicy(
  customer: Customer,
  account: WhatsAppAccount,
  env: Settings,
  template?: MessageTemplate,
  now = new Date(),
) {
  const connected =
    account.status === "connected" &&
    account.shopId === customer.shopId &&
    (!account.expiresAt || account.expiresAt > now);
  const open =
    serviceOpen(customer.lastInboundAt, now) &&
    customer.inboundConnection === account._id;
  const allowed =
    connected &&
    (template
      ? template.shopId === customer.shopId &&
        template.wabaId === account.wabaId &&
        template.mode === account.mode &&
        eligible(template, now) &&
        customer.consentStatus === "subscribed" &&
        customer.marketingConsent &&
        customer.consentWaba === account.wabaId
      : open);
  return {
    allowed,
    open,
    kind: template ? "marketing_template" : "service_reply",
    unitCost: template ? env.WA_MARKETING_UNIT_COST : env.WA_SERVICE_UNIT_COST,
    currency: env.WA_COST_CURRENCY,
  };
}
