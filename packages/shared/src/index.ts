import { z } from "zod";
export const healthSchema = z.object({
  success: z.literal(true),
  message: z.string(),
  data: z.object({ status: z.enum(["live", "ready"]) }),
});
export const errorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.uuid(),
  }),
});
export * from "./shops.js";
export * from "./templates.js";
