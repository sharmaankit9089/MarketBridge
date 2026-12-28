import { z } from "zod";
export const capabilities = [
  "profile",
  "customers",
  "templates",
  "campaigns",
  "analytics",
] as const;
export const permissions = z
  .array(z.enum(capabilities))
  .max(capabilities.length)
  .refine((v) => new Set(v).size === v.length);
export const business = z.strictObject({
  name: z.string().trim().min(2).max(100),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().max(600).default(""),
  publicId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/),
  email: z.email().max(254).toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[1-9]\d{9,14}$/),
  address: z.string().trim().min(3).max(300),
  logo: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .or(z.literal(""))
    .default(""),
  timezone: z
    .string()
    .max(80)
    .refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return true;
      } catch {
        return false;
      }
    })
    .default("Asia/Kolkata"),
  language: z.enum(["en", "hi"]).default("en"),
});
export const shopStatus = z.enum(["pending", "active", "suspended"]);
export const shopSchema = business.extend({
  _id: z.uuid(),
  ownerId: z.uuid(),
  status: shopStatus,
  subscriptionStatus: z.string(),
  integrationStatus: z.string(),
  onboardingStatus: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const memberSchema = z.object({
  _id: z.uuid(),
  shopId: z.uuid(),
  email: z.email(),
  permissions,
  status: z.enum(["invited", "active"]),
  expiresAt: z.string().optional(),
});
export const ticketSchema = z.object({
  _id: z.uuid(),
  shopId: z.uuid(),
  subject: z.string(),
  body: z.string(),
  status: z.enum(["open", "resolved"]),
  reply: z.string().optional(),
});
export const eventSchema = z.object({
  _id: z.uuid(),
  shopId: z.uuid(),
  actorId: z.uuid(),
  action: z.string(),
  createdAt: z.string(),
  target: z.string().optional(),
});
export const workspace = z.object({
  shop: shopSchema,
  role: z.enum(["SHOP_OWNER", "SHOP_STAFF", "SUPER_ADMIN"]),
  permissions,
  canCampaign: z.boolean(),
  steps: z.array(z.object({ name: z.string(), done: z.boolean() })),
  staff: z.array(memberSchema),
  support: z.array(ticketSchema),
  notifications: z.array(
    z.object({ _id: z.uuid(), message: z.string(), createdAt: z.string() }),
  ),
  activity: z.array(eventSchema),
});
export const directory = z.object({
  shops: z.array(shopSchema),
  invitations: z.array(
    z.object({ _id: z.uuid(), name: z.string(), permissions }),
  ),
  total: z.number(),
  page: z.number(),
});
export type Business = z.infer<typeof business>;
export type Workspace = z.infer<typeof workspace>;
