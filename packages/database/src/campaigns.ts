import type { Connection } from "mongoose";
export type CampaignState =
  | "DRAFT"
  | "SCHEDULED"
  | "QUEUED"
  | "PROCESSING"
  | "COMPLETED"
  | "PARTIALLY_FAILED"
  | "FAILED"
  | "CANCELLED";
export type RecipientState =
  | "PENDING"
  | "PROCESSING"
  | "ACCEPTED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "SKIPPED"
  | "CANCELLED"
  | "UNKNOWN";
export type CampaignInput = {
  name: string;
  templateId: string;
  audience: { tag?: string; ids?: string[]; consentStatus: "subscribed" };
  values: string[];
  mediaId?: string;
};
export type Price = {
  channel: "whatsapp";
  recipientCountry: string;
  messageCategory: "MARKETING";
  rate: number | null;
  currency: string;
  effectiveFrom: Date;
  source: string;
};
export type Campaign = CampaignInput & {
  deliveryMode?: "mock" | "live";
  _id: string;
  shopId: string;
  actorId: string;
  createdAt: Date;
  runAt: Date;
  status: CampaignState;
  templateName: string;
  fingerprint: string;
  accountId: string;
  selected: number;
  eligible: number;
  price: Price;
  estimate: number | null;
  requestKey: string;
  requestHash: string;
  launchKey?: string;
  launchHash?: string;
  finishedAt?: Date;
};
export type Recipient = {
  _id: string;
  shopId: string;
  campaignId: string;
  customerId: string;
  status: RecipientState;
  batch: number;
  attempts: number;
  updatedAt: Date;
  nextAt: Date;
  claim?: string;
  providerId?: string;
  messageKey?: string;
  reason?: string;
};
export function campaignStore(connection: Connection) {
  const db = connection.db!;
  const campaigns = db.collection<Campaign>("campaigns"),
    recipients = db.collection<Recipient>("campaignRecipients"),
    quotas = db.collection<{
      _id: string;
      shopId: string;
      count: number;
      micros: number;
    }>("campaignQuotas"),
    prices = db.collection<Price & { _id: string; shopId: string }>(
      "campaignPrices",
    );
  async function initCampaigns() {
    await Promise.all([
      campaigns.createIndex({ shopId: 1, requestKey: 1 }, { unique: true }),
      campaigns.createIndex(
        { shopId: 1, launchKey: 1 },
        {
          unique: true,
          partialFilterExpression: { launchKey: { $type: "string" } },
        },
      ),
      campaigns.createIndex({ status: 1, runAt: 1 }),
      campaigns.createIndex({ shopId: 1, createdAt: -1 }),
      recipients.createIndex(
        { shopId: 1, campaignId: 1, customerId: 1 },
        { unique: true },
      ),
      recipients.createIndex({
        shopId: 1,
        campaignId: 1,
        status: 1,
        nextAt: 1,
        batch: 1,
      }),
      recipients.createIndex(
        { shopId: 1, messageKey: 1 },
        {
          unique: true,
          partialFilterExpression: { messageKey: { $type: "string" } },
        },
      ),
      prices.createIndex({ shopId: 1, recipientCountry: 1, effectiveFrom: -1 }),
    ]);
  }
  return { campaigns, recipients, quotas, prices, initCampaigns };
}
