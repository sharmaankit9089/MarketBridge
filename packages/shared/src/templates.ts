import { z } from "zod";
export const templateDraft = z
  .strictObject({
    name: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,127}$/),
    language: z.enum([
      "en",
      "en_US",
      "en_GB",
      "hi",
      "bn",
      "gu",
      "mr",
      "ta",
      "te",
      "ml",
      "kn",
      "pa",
      "es",
      "fr",
      "de",
      "pt_BR",
    ]),
    body: z.string().trim().min(1).max(1024),
    examples: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(120)
          .regex(/^[^{}\r\n]+$/),
      )
      .max(10),
    footer: z
      .string()
      .trim()
      .max(60)
      .regex(/^[^{}\r\n]*$/),
    header: z.enum(["NONE", "IMAGE", "VIDEO", "DOCUMENT"]),
    mediaHandle: z.string().trim().max(2048),
    buttons: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(25)
          .regex(/^[^{}\r\n]+$/),
      )
      .max(3),
  })
  .refine((d) => {
    const vars = [...d.body.matchAll(/\{\{(\d+)\}\}/g)];
    return (
      !/[{}]/.test(d.body.replace(/\{\{\d+\}\}/g, "")) &&
      !/^\{\{|\}\}$|\}\}\s*\{\{/.test(d.body) &&
      vars.length === d.examples.length &&
      vars.every((v, i) => v[1] === String(i + 1)) &&
      new Set(d.buttons.map((b) => b.toLowerCase())).size ===
        d.buttons.length &&
      (d.header === "NONE"
        ? !d.mediaHandle
        : !!d.mediaHandle && !/\s|^https?:/i.test(d.mediaHandle))
    );
  }, "Use sequential numbered variables with one example each, distinct buttons and a Meta upload handle for media.");
export function preview(body: string, values: string[]) {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (match, index) => values[Number(index) - 1] || match,
  );
}
