import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { createRequire } from "node:module";
const loadPackage = createRequire(import.meta.url);

import type { Accounts, Customer, ShopQr, Shop } from "@mb/database";
import type { Settings } from "@mb/config";
import { HttpError } from "../../error.js";
import { entitlements } from "../shops/entitlements.js";
const missing = () => new HttpError(404, "NOT_FOUND", "Resource unavailable");
type Filters = {
  page: number;
  q?: string;
  source?: Customer["source"];
  consentStatus?: Customer["consentStatus"];
  tag?: string;
};
export function csvCell(value: string) {
  const safe = /^[\s\p{Cc}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(value)
    ? "'" + value
    : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function crm(db: Accounts, env: Settings) {
  async function access(
    shopId: string,
    userId: string,
    ownerOnly: boolean,
    exporting = false,
  ) {
    const member = await db.membership(shopId, userId);
    if (
      !member ||
      (!exporting &&
        !entitlements(env.NODE_ENV, env.PAYMENT_PROVIDER_MODE).permits(
          member.shop,
          "customers",
        )) ||
      (member.role !== "SHOP_OWNER" &&
        (ownerOnly || !member.permissions.includes("customers")))
    )
      throw new HttpError(403, "FORBIDDEN", "Customer access denied");
    return member.shop;
  }
  async function linked(shopId: string) {
    const account = await db.whatsapp.findOne({
      shopId,
      status: "connected",
      mode: env.WHATSAPP_PROVIDER_MODE,
    });
    if (!account || (account.expiresAt && account.expiresAt <= new Date()))
      throw missing();
    const phone = account.displayPhoneNumber.replace(/\D/g, "");
    if (!/^[1-9]\d{6,14}$/.test(phone)) throw missing();
    return { connectionId: account._id, phone, shopId };
  }
  async function qr(shop: Shop, userId: string, generate: boolean) {
    if (
      env.WHATSAPP_PROVIDER_MODE === "live" &&
      !env.API_URL.startsWith("https://")
    )
      throw new HttpError(
        400,
        "INVALID_REQUEST",
        "Set API_URL to the public HTTPS origin before creating live codes",
      );
    const ref = await linked(shop._id);
    let row = await db.qr.findOne(ref);
    if (generate) {
      const next: ShopQr = {
        ...ref,
        _id: shop._id,
        code: randomUUID(),
        scans: 0,
        message:
          "Hi! I would like to receive offers and updates from " +
          shop.name +
          " on WhatsApp.",
        createdAt: new Date(),
      };
      await db.transaction(async (session) => {
        await db.qr.replaceOne({ _id: shop._id, shopId: shop._id }, next, {
          session,
          upsert: true,
        });
        await db.record(session, shop._id, userId, "qr.generate", next.code);
      });
      row = next;
    }
    if (!row) return null;
    const url = env.API_URL + "/api/v1/q/" + row.code;
    return {
      url,
      phone: row.phone,
      message: row.message,
      scans: row.scans,
      png: await QRCode.toDataURL(url, { width: 960 }),
      svg:
        "data:image/svg+xml;base64," +
        Buffer.from(await QRCode.toString(url, { type: "svg" })).toString(
          "base64",
        ),
    };
  }
  async function scan(code: string) {
    const row = await db.qr.findOne({ code });
    if (
      !row ||
      !(await db.shops.findOne({ _id: row.shopId, status: "active" }))
    )
      throw missing();
    const ref = await linked(row.shopId);
    if (
      !(await db.qr.updateOne({ code, ...ref }, { $inc: { scans: 1 } }))
        .matchedCount
    )
      throw missing();
    return (
      "https://wa.me/" + ref.phone + "?text=" + encodeURIComponent(row.message)
    );
  }
  async function list(
    shopId: string,
    userId: string,
    { q, source, consentStatus, tag, page }: Filters,
    format?: "csv" | "xlsx",
  ) {
    const term = q?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter = {
      shopId,
      ...(source && { source }),
      ...(consentStatus && { consentStatus }),
      ...(tag && { tags: tag }),
      ...(term && {
        $or: [
          { name: new RegExp(term, "i") },
          { phone: new RegExp(term.replace(/^\\\+/, "")) },
          { whatsappUserId: new RegExp(term, "i") },
        ],
      }),
    };
    const total = await db.customers.countDocuments(filter);
    const rows = await db.customers
      .find(filter, {
        projection: {
          identities: 0,
          shopId: 0,
          reply: 0,
          consentWaba: 0,
          inboundConnection: 0,
        },
      })
      .sort({ lastInteractionAt: -1, _id: 1 })
      .skip(format ? 0 : (page - 1) * 20)
      .limit(format ? 5001 : 20)
      .toArray();
    if (!format) return { rows, total, page };
    if (rows.length > 5000)
      throw new HttpError(
        400,
        "INVALID_REQUEST",
        "Filter to 5000 customers or fewer",
      );
    const values = [
      [
        "Profile name",
        "Phone",
        "WhatsApp ID",
        "Source",
        "Consent",
        "Tags",
        "First interaction",
        "Last interaction",
        "Registered",
      ],
      ...rows.map((r) => [
        r.name,
        r.phone ?? "",
        r.whatsappUserId,
        r.source,
        r.consentStatus,
        r.tags.join(", "),
        r.firstInteractionAt.toISOString(),
        r.lastInteractionAt.toISOString(),
        r.createdAt.toISOString(),
      ]),
    ];
    let file: Buffer;
    if (format === "csv")
      file = Buffer.from(
        "\uFEFF" + values.map((row) => row.map(csvCell).join(",")).join("\r\n"),
      );
    else {
      // Load the CommonJS dependency only when an Excel export is requested.
      const ExcelJS: typeof import("exceljs") = loadPackage("exceljs");
      const workbook = new ExcelJS.Workbook(),
        sheet = workbook.addWorksheet("Customers");
      sheet.addRows(values);
      sheet.columns.forEach((c) => {
        c.width = 28;
      });
      sheet.getRow(1).font = { bold: true };
      file = Buffer.from(await workbook.xlsx.writeBuffer());
    }
    await db.transaction((session) =>
      db.record(session, shopId, userId, "customers.export." + format),
    );
    return { content: file.toString("base64") };
  }
  async function edit(
    shopId: string,
    userId: string,
    _id: string,
    tags?: string[],
  ) {
    await db.transaction(async (session) => {
      const filter = { _id, shopId };
      if (tags) {
        if (
          !(
            await db.customers.updateOne(
              filter,
              { $set: { tags: [...new Set(tags)], updatedAt: new Date() } },
              { session },
            )
          ).matchedCount
        )
          throw missing();
      } else {
        if (!(await db.customers.deleteOne(filter, { session })).deletedCount)
          throw missing();
        await db.consents.deleteMany({ shopId, customerId: _id }, { session });
      }
      await db.record(
        session,
        shopId,
        userId,
        tags ? "customer.tags" : "customer.delete",
        _id,
      );
    });
    return { id: _id };
  }
  async function history(shopId: string, customerId: string) {
    const customer = await db.customers.findOne({ shopId, _id: customerId });
    if (!customer) throw missing();
    const account = await db.whatsapp.findOne({ shopId, status: "connected" });
    const events = await db.consents
      .find(
        { shopId, customerId },
        { projection: { _id: 0, shopId: 0, wabaId: 0, customerId: 0 } },
      )
      .sort({ at: -1, recordedAt: -1 })
      .limit(100)
      .toArray();
    return {
      events,
      reply: customer.reply?.state,
      windowEnds:
        account &&
        customer.inboundConnection === account._id &&
        customer.lastInboundAt
          ? new Date(+customer.lastInboundAt + 86400000)
          : null,
    };
  }
  return { access, qr, scan, list, edit, history };
}
