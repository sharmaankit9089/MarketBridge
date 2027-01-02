import { billingStore } from "./billing.js";
import { campaignStore } from "./campaigns.js";
import { templateStore } from "./templates.js";
import { customerStore } from "./customers.js";
import { whatsAppStore } from "./whatsapp.js";
import { shopStore } from "./shops.js";
import type { Connection, mongo } from "mongoose";
import { randomUUID, createHash } from "node:crypto";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export type MailKind =
  | "verify"
  | "welcome"
  | "reset"
  | "changed"
  | "subscription"
  | "paid"
  | "failed"
  | "cancelled"
  | "expiry"
  | "invitation"
  | "notice";
export type Session = {
  id: string;
  hash: string;
  createdAt: Date;
  expiresAt: Date;
};
export type Account = {
  _id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "SHOP_OWNER" | "SUPER_ADMIN" | "SHOP_STAFF";
  status: "pending" | "active" | "suspended";
  createdAt: Date;
  sessions: Session[];
  verify?: Challenge;
  reset?: Challenge;
};
type Challenge = { id: string; expiresAt: Date; hash?: string };
export type Delivery = {
  _id: string;
  userId: string;
  kind: MailKind;
  invitation?: { shopId: string; memberId: string };
  createdAt: Date;
  status:
    | "pending"
    | "sending"
    | "accepted"
    | "mock"
    | "failed"
    | "skipped"
    | "delivered"
    | "bounced";
  messageId?: string;
  lease?: Date;
  updatedAt?: Date;
};
export function accounts(connection: Connection) {
  const campaigns = campaignStore(connection);
  const catalog = templateStore(connection);
  const crm = customerStore(connection);
  const billing = billingStore(connection);
  const wa = whatsAppStore(connection);
  const shops = shopStore(connection);
  const db = connection.db!;
  const users = db.collection<Account>("users");
  const mail = db.collection<Delivery>("emailDeliveries");
  async function init() {
    await Promise.all([
      billing.initBilling(),
      campaigns.initCampaigns(),
      catalog.initTemplates(),
      crm.initCustomers(),
      shops.initShops(),
      wa.initWhatsApp(),
      users.createIndex({ email: 1 }, { unique: true }),
      users.createIndex({ "verify.hash": 1 }, { sparse: true }),
      users.createIndex({ "reset.hash": 1 }, { sparse: true }),
      mail.createIndex({ status: 1, createdAt: 1 }),
      mail.createIndex({ messageId: 1 }, { sparse: true }),
    ]);
  }
  async function transaction<T>(
    fn: (session: mongo.ClientSession) => Promise<T>,
  ) {
    const session = await connection.startSession();
    try {
      return await session.withTransaction(fn);
    } finally {
      await session.endSession();
    }
  }
  async function enqueue(
    session: mongo.ClientSession,
    userId: string,
    kind: MailKind,
    id: string = randomUUID(),
  ) {
    await mail.insertOne(
      { _id: id, userId, kind, status: "pending", createdAt: new Date() },
      { session },
    );
  }
  return {
    ...billing,
    ...campaigns,
    ...catalog,
    ...crm,
    ...wa,
    ...shops,
    users,
    mail,
    init,
    transaction,
    enqueue,
  };
}
export type Accounts = ReturnType<typeof accounts>;
