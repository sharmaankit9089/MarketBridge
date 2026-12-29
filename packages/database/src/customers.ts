import type { Connection } from "mongoose";
export type Customer = {
  _id: string;
  shopId: string;
  name: string;
  phone: string | null;
  whatsappUserId: string;
  identities: string[];
  source: "qr" | "whatsapp";
  tags: string[];
  marketingConsent: boolean;
  consentStatus: "unknown" | "subscribed" | "opted_out";
  consentAt: Date | null;
  firstInteractionAt: Date;
  lastInteractionAt: Date;
  createdAt: Date;
  updatedAt: Date;
  interactions: number;
};
type Consent = {
  _id: string;
  shopId: string;
  customerId: string;
  status: Customer["consentStatus"];
  source: Customer["source"];
  at: Date;
  wording: string;
  version: number;
};
export type ShopQr = {
  _id: string;
  code: string;
  shopId: string;
  connectionId: string;
  phone: string;
  message: string;
  scans: number;
  createdAt: Date;
};
export function customerStore(connection: Connection) {
  const db = connection.db!,
    customers = db.collection<Customer>("customers"),
    consents = db.collection<Consent>("consentEvents"),
    qr = db.collection<ShopQr>("shopQr");
  async function initCustomers() {
    await Promise.all([
      customers.createIndex({ shopId: 1, identities: 1 }, { unique: true }),
      customers.createIndex({ shopId: 1, lastInteractionAt: -1, _id: 1 }),
      customers.createIndex({ shopId: 1, tags: 1 }),
      customers.createIndex({ shopId: 1, consentStatus: 1 }),
      consents.createIndex({ shopId: 1, customerId: 1, at: -1 }),
      qr.createIndex({ code: 1 }, { unique: true }),
    ]);
  }
  return { customers, consents, qr, initCustomers };
}
