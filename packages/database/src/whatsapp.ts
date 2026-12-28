import type { Connection } from "mongoose";
export type Asset = { wabaId: string; phoneNumberId: string };
export type WhatsAppAccount = Asset & {
  _id: string;
  shopId: string;
  mode: "mock" | "live";
  displayPhoneNumber: string;
  coexistence: boolean;
  encryptedToken: string;
  status: "connected" | "attention" | "connecting";
  expiresAt: Date | null;
  checkedAt: Date;
  limit: string | null;
  quality: string | null;
  revision: string;
};
export type Signup = {
  _id: string;
  shopId: string;
  userId: string;
  sessionId: string;
  expiresAt: Date;
  mode: "mock" | "live";
  mockCode?: string;
};
export const deliveryStates = ["sent", "failed", "delivered", "read"] as const;
export type DeliveryState = (typeof deliveryStates)[number];
export type WhatsAppEvent = {
  _id: string;
  shopId: string | null;
  connectionId: string | null;
  revision: string | null;
  kind: "message" | "status" | "revoked" | "sync" | "unsupported";
  state:
    "pending" | "processed" | "unknown" | "unsupported" | "stale" | "failed";
  receivedAt: Date;
  processedAt?: Date;
  encryptedPayload?: string;
  messageKey?: string;
  delivery?: DeliveryState;
  occurredAt: Date;
};
type Receipt = {
  _id: string;
  shopId: string;
  delivery: DeliveryState;
  occurredAt: Date;
};
export function whatsAppStore(connection: Connection) {
  const db = connection.db!;
  const whatsapp = db.collection<WhatsAppAccount>("whatsappAccounts");
  const operations = db.collection<{
    _id: string;
    lock: string;
    expiresAt: Date;
  }>("whatsappOperations");
  const signups = db.collection<Signup>("whatsappSignups");
  const events = db.collection<WhatsAppEvent>("whatsappEvents");
  const receipts = db.collection<Receipt>("whatsappReceipts");
  async function initWhatsApp() {
    await Promise.all([
      whatsapp.createIndex({ shopId: 1 }, { unique: true }),
      whatsapp.createIndex({ wabaId: 1 }, { unique: true }),
      whatsapp.createIndex({ phoneNumberId: 1 }, { unique: true }),
      whatsapp.createIndex({ status: 1, expiresAt: 1 }),
      operations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      signups.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      signups.createIndex({ shopId: 1, sessionId: 1 }),
      events.createIndex({ state: 1, receivedAt: 1 }),
      events.createIndex({ shopId: 1, receivedAt: -1 }),
      receipts.createIndex({ shopId: 1, occurredAt: -1 }),
    ]);
  }
  return { operations, whatsapp, signups, events, receipts, initWhatsApp };
}
