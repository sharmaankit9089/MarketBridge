import type { Connection, mongo } from "mongoose";
import { randomUUID } from "node:crypto";
export type Shop = {
  _id: string;
  ownerId: string;
  name: string;
  category: string;
  description: string;
  publicId: string;
  email: string;
  phone: string;
  address: string;
  logo: string;
  timezone: string;
  language: "en" | "hi";
  status: "pending" | "active" | "suspended";
  billing?: import("./billing.js").Grant;
  override?: {
    mode: import("./billing.js").BillingMode;
    until: Date;
    planId: string;
    reason: string;
    actorId: string;
    limits: import("./billing.js").Limits;
  };
  subscriptionStatus: "inactive" | "active";
  integrationStatus: "disconnected" | "connected";
  onboardingStatus: "approval" | "subscription" | "whatsapp" | "qr" | "ready";
  createdAt: Date;
  updatedAt: Date;
};
export type Staff = {
  _id: string;
  shopId: string;
  email: string;
  userId?: string;
  permissions: (
    "profile" | "customers" | "templates" | "campaigns" | "analytics"
  )[];
  status: "invited" | "active";
  expiresAt?: Date;
};
type Ticket = {
  _id: string;
  shopId: string;
  subject: string;
  body: string;
  status: "open" | "resolved";
  reply?: string;
  createdAt: Date;
  updatedAt: Date;
};
type Activity = {
  _id: string;
  shopId: string;
  actorId: string;
  action: string;
  target?: string;
  createdAt: Date;
};
type Notice = { _id: string; shopId: string; message: string; createdAt: Date };
export function shopStore(connection: Connection) {
  const db = connection.db!;
  const shops = db.collection<Shop>("shops"),
    staff = db.collection<Staff>("shopMemberships"),
    support = db.collection<Ticket>("supportTickets"),
    audit = db.collection<Activity>("auditLogs"),
    notifications = db.collection<Notice>("notifications");
  async function initShops() {
    await Promise.all([
      shops.createIndex({ ownerId: 1 }, { unique: true }),
      shops.createIndex({ publicId: 1 }, { unique: true }),
      shops.createIndex({ status: 1, createdAt: -1 }),
      staff.createIndex({ shopId: 1, email: 1 }, { unique: true }),
      staff.createIndex({ userId: 1, status: 1 }),
      staff.createIndex({ email: 1, status: 1 }),
      staff.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      support.createIndex({ shopId: 1, updatedAt: -1 }),
      support.createIndex({ status: 1, updatedAt: -1 }),
      audit.createIndex({ shopId: 1, createdAt: -1 }),
      audit.createIndex({ createdAt: -1 }),
      notifications.createIndex({ shopId: 1, createdAt: -1 }),
    ]);
  }
  async function record(
    session: mongo.ClientSession,
    shopId: string,
    actorId: string,
    action: string,
    target?: string,
    message?: string,
  ) {
    const createdAt = new Date();
    await audit.insertOne(
      {
        _id: randomUUID(),
        shopId,
        actorId,
        action,
        ...(target ? { target } : {}),
        createdAt,
      },
      { session },
    );
    if (message)
      await notifications.insertOne(
        { _id: randomUUID(), shopId, message, createdAt },
        { session },
      );
  }
  async function membership(
    shopId: string,
    userId: string,
    session?: mongo.ClientSession,
  ) {
    const shop = await shops.findOne({ _id: shopId }, { session });
    if (!shop) return;
    if (shop.ownerId === userId)
      return { shop, role: "SHOP_OWNER" as const, permissions: [] };
    const member = await staff.findOne(
      { shopId, userId, status: "active" },
      { session },
    );
    if (member)
      return {
        shop,
        role: "SHOP_STAFF" as const,
        permissions: member.permissions,
      };
  }
  return {
    shops,
    staff,
    support,
    audit,
    notifications,
    record,
    initShops,
    membership,
  };
}
export type Transaction = mongo.ClientSession;
