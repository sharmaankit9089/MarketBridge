import type { Connection } from "mongoose";
export type TemplateContent = {
  name: string;
  language: string;
  body: string;
  examples: string[];
  footer: string;
  header: "NONE" | "IMAGE" | "VIDEO" | "DOCUMENT";
  mediaHandle: string;
  buttons: string[];
};
export type MessageTemplate = TemplateContent & {
  _id: string;
  shopId: string;
  wabaId: string;
  mode: "mock" | "live";
  providerId?: string;
  category: string;
  status: string;
  supported: boolean;
  selected?: boolean;
  updatedAt: Date;
  syncedAt?: Date;
};
export function templateStore(connection: Connection) {
  const templates =
    connection.db!.collection<MessageTemplate>("messageTemplates");
  const initTemplates = () =>
    templates.createIndex(
      { shopId: 1, mode: 1, wabaId: 1, name: 1, language: 1 },
      { unique: true },
    );
  return { templates, initTemplates };
}
