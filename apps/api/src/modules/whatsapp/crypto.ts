import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Binding ciphertext to its record prevents a valid token being moved to another tenant.
export function vault(hex: string) {
  const key = Buffer.from(hex, "hex");
  return {
    seal(value: string, context: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(context));
      const bytes = Buffer.concat([
        cipher.update(value, "utf8"),
        cipher.final(),
      ]);
      return [
        "v1",
        iv.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        bytes.toString("base64url"),
      ].join(".");
    },
    open(value: string, context: string) {
      const [version, iv, tag, data, ...extra] = value.split(".");
      if (version !== "v1" || !iv || !tag || !data || extra.length)
        throw new Error("Invalid envelope");
      const cipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(iv, "base64url"),
        { authTagLength: 16 },
      );
      cipher.setAAD(Buffer.from(context));
      cipher.setAuthTag(Buffer.from(tag, "base64url"));
      return Buffer.concat([
        cipher.update(Buffer.from(data, "base64url")),
        cipher.final(),
      ]).toString("utf8");
    },
  };
}
