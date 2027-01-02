import { randomUUID } from "node:crypto";
import type { Settings } from "@mb/config";
import { limits } from "@mb/billing";
import type { Accounts, Account, Shop, Staff, Transaction } from "@mb/database";
import { capabilities, type Business } from "@mb/shared";
import { HttpError } from "../../error.js";
import { entitlements, onboarding } from "./entitlements.js";

const missing = () => new HttpError(404, "NOT_FOUND", "Resource unavailable");
const denied = () =>
  new HttpError(403, "FORBIDDEN", "Insufficient shop access");
const conflict = () =>
  new HttpError(
    409,
    "CONFLICT",
    "This action is unavailable in the current state",
  );
const admin = (actor: Account) => {
  if (actor.role !== "SUPER_ADMIN") throw denied();
};
type Query = {
  page: number;
  q?: string;
  status?: Shop["status"];
  onboarding?: Shop["onboardingStatus"];
};
type Access = "manage" | "profile" | "support";
export function shopService(db: Accounts, env: Settings) {
  const policy = entitlements(env.NODE_ENV, env.PAYMENT_PROVIDER_MODE);
  function publicShop(shop: Shop) {
    const row = { ...shop };
    if (shop.billing)
      row.subscriptionStatus =
        shop.billing.mode === env.PAYMENT_PROVIDER_MODE &&
        shop.billing.until > new Date()
          ? "active"
          : "inactive";
    delete row.billing;
    delete row.override;
    return row;
  }
  async function directory(
    actor: Account,
    { page, q, status, onboarding }: Query,
  ) {
    const isAdmin = actor.role === "SUPER_ADMIN";
    if (!isAdmin && (q || status || onboarding)) throw denied();
    const links = isAdmin
      ? []
      : await db.staff.find({ userId: actor._id, status: "active" }).toArray();
    const term = q?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter = isAdmin
      ? {
          ...(status ? { status } : {}),

          ...(term
            ? {
                $or: ["name", "publicId", "email", "phone"].map((key) => ({
                  [key]: { $regex: term, $options: "i" },
                })),
              }
            : {}),
        }
      : {
          $or: [
            { ownerId: actor._id },
            {
              _id: { $in: links.map((m) => m.shopId) },
              status: "active" as const,
            },
          ],
        };
    // Calculate the next step from current records before filtering and paging.
    const [result] = await db.shops
      .aggregate<{ shops: Shop[]; counts: { n: number }[] }>([
        { $match: filter },
        { $sort: { createdAt: -1, _id: 1 } },
        {
          $lookup: {
            from: db.whatsapp.collectionName,
            localField: "_id",
            foreignField: "shopId",
            pipeline: [
              {
                $match: {
                  mode: env.WHATSAPP_PROVIDER_MODE,
                  status: "connected",
                  $or: [
                    { expiresAt: null },
                    { expiresAt: { $gt: new Date() } },
                  ],
                },
              },
              { $project: { _id: 1 } },
              { $limit: 1 },
            ],
            as: "connections",
          },
        },
        {
          $lookup: {
            from: db.qr.collectionName,
            localField: "_id",
            foreignField: "shopId",
            let: { ids: "$connections._id" },
            pipeline: [
              { $match: { $expr: { $in: ["$connectionId", "$$ids"] } } },
              { $project: { _id: 1 } },
              { $limit: 1 },
            ],
            as: "codes",
          },
        },
        {
          $set: {
            onboardingStatus: {
              $switch: {
                branches: [
                  { case: { $eq: ["$status", "pending"] }, then: "approval" },
                  {
                    case: {
                      $not: [
                        {
                          $and: [
                            {
                              $eq: ["$billing.mode", env.PAYMENT_PROVIDER_MODE],
                            },
                            { $gt: ["$billing.until", "$$NOW"] },
                          ],
                        },
                      ],
                    },
                    then: "subscription",
                  },
                  {
                    case: { $eq: [{ $size: "$connections" }, 0] },
                    then: "whatsapp",
                  },
                  { case: { $eq: [{ $size: "$codes" }, 0] }, then: "qr" },
                ],
                default: "ready",
              },
            },
          },
        },
        { $unset: ["connections", "codes"] },
        ...(onboarding ? [{ $match: { onboardingStatus: onboarding } }] : []),
        {
          $facet: {
            shops: [{ $skip: (page - 1) * 20 }, { $limit: 20 }],
            counts: [{ $count: "n" }],
          },
        },
      ])
      .toArray();
    const shops = result?.shops ?? [];
    const invitations = isAdmin
      ? []
      : await db.staff
          .aggregate<{
            _id: string;
            name: string;
            permissions: Staff["permissions"];
          }>([
            {
              $match: {
                email: actor.email,
                status: "invited",
                expiresAt: { $gt: new Date() },
              },
            },
            {
              $lookup: {
                from: "shops",
                localField: "shopId",
                foreignField: "_id",
                as: "business",
              },
            },
            { $unwind: "$business" },
            { $match: { "business.status": "active" } },
            { $project: { name: "$business.name", permissions: 1 } },
          ])
          .toArray();
    return {
      shops: shops.map(publicShop),
      invitations,
      total: result?.counts[0]?.n ?? 0,
      page,
    };
  }
  async function detail(actor: Account, id: string) {
    const isAdmin = actor.role === "SUPER_ADMIN";
    const member = isAdmin ? undefined : await db.membership(id, actor._id);
    const shop = isAdmin ? await db.shops.findOne({ _id: id }) : member?.shop;
    if (!shop) throw missing();
    const owner = member?.role === "SHOP_OWNER";
    if (!isAdmin && !owner && shop.status === "suspended") throw denied();
    const permissions = owner ? [...capabilities] : (member?.permissions ?? []);
    const scope = { shopId: shop._id };
    const [staff, support, notifications, activity] = await Promise.all([
      owner
        ? db.staff
            .find({
              ...scope,
              $or: [{ status: "active" }, { expiresAt: { $gt: new Date() } }],
            })
            .project({
              _id: 1,
              email: 1,
              permissions: 1,
              status: 1,
              shopId: 1,
              expiresAt: 1,
            })
            .toArray()
        : [],
      isAdmin || owner
        ? db.support.find(scope).sort({ updatedAt: -1 }).limit(100).toArray()
        : [],
      owner
        ? db.notifications
            .find(scope)
            .sort({ createdAt: -1 })
            .limit(50)
            .toArray()
        : [],
      isAdmin
        ? db.audit.find(scope).sort({ createdAt: -1 }).limit(100).toArray()
        : [],
    ]);
    return {
      shop: publicShop(shop),
      role: isAdmin ? "SUPER_ADMIN" : member!.role,
      permissions,
      canCampaign:
        permissions.includes("campaigns") && policy.permits(shop, "campaigns"),
      steps: onboarding(
        publicShop(shop),
        shop.integrationStatus === "connected" &&
          !!(await db.qr.findOne({ shopId: shop._id })),
      ),
      staff,
      support,
      notifications,
      activity,
    };
  }
  async function create(actor: Account, business: Business) {
    if (actor.role !== "SHOP_OWNER") throw denied();
    const now = new Date();
    const shop: Shop = {
      ...business,
      _id: randomUUID(),
      ownerId: actor._id,
      createdAt: now,
      updatedAt: now,
      subscriptionStatus: "inactive",
      integrationStatus: "disconnected",
      status: env.SHOP_APPROVAL_REQUIRED ? "pending" : "active",
      onboardingStatus: env.SHOP_APPROVAL_REQUIRED
        ? "approval"
        : "subscription",
    };
    await db.transaction(async (session) => {
      await db.shops.insertOne(shop, { session });
      await db.record(
        session,
        shop._id,
        actor._id,
        "shop.created",
        undefined,
        env.SHOP_APPROVAL_REQUIRED
          ? "Profile submitted for approval."
          : "Shop activated.",
      );
    });
    return shop;
  }
  async function change(
    actor: Account,
    id: string,
    access: Access,
    work: (shop: Shop, session: Transaction) => Promise<void>,
  ) {
    await db.transaction(async (session) => {
      const membership = await db.membership(id, actor._id, session);
      if (!membership) throw missing();
      const { shop, role, permissions } = membership;
      if (
        role !== "SHOP_OWNER" &&
        (access !== "profile" ||
          !permissions.includes("profile") ||
          shop.status !== "active")
      )
        throw denied();
      if (access !== "support" && shop.status === "suspended") throw denied();
      if (access === "manage" && shop.status !== "active") throw denied();
      // Serialize shop changes against permission revocations and status changes.
      await db.shops.updateOne(
        { _id: shop._id },
        { $currentDate: { updatedAt: true } },
        { session },
      );
      await work(shop, session);
    });
  }
  async function update(actor: Account, id: string, data: Business) {
    await change(actor, id, "profile", async (shop, session) => {
      if (
        actor._id !== shop.ownerId &&
        (["publicId", "language", "timezone", "email", "phone"] as const).some(
          (k) => shop[k] !== data[k],
        )
      )
        throw denied();
      await db.shops.updateOne({ _id: shop._id }, { $set: data }, { session });
      await db.record(
        session,
        id,
        actor._id,
        "shop.updated",
        undefined,
        "Business profile updated.",
      );
    });
  }
  async function invite(
    actor: Account,
    id: string,
    email: string,
    permissions: Staff["permissions"],
  ) {
    if (email === actor.email) throw conflict();
    await change(actor, id, "manage", async (shop, session) => {
      const now = new Date(),
        memberId = randomUUID();
      await db.staff.deleteOne(
        { shopId: id, email, status: "invited", expiresAt: { $lte: now } },
        { session },
      );
      const staffLimit = limits(shop, env.PAYMENT_PROVIDER_MODE)?.staffLimit;
      if (
        staffLimit === undefined ||
        (await db.staff.countDocuments(
          {
            shopId: id,
            $or: [{ status: "active" }, { expiresAt: { $gt: now } }],
          },
          { session },
        )) >= staffLimit
      )
        throw new HttpError(409, "STAFF_LIMIT", "Plan staff limit reached");
      await db.staff.insertOne(
        {
          _id: memberId,
          shopId: shop._id,
          email,
          permissions,
          status: "invited",
          expiresAt: new Date(now.getTime() + 7 * 86400000),
        },
        { session },
      );
      await db.mail.insertOne(
        {
          _id: randomUUID(),
          userId: actor._id,
          kind: "invitation",
          invitation: { shopId: id, memberId },
          createdAt: now,
          status: "pending",
        },
        { session },
      );
      await db.record(
        session,
        id,
        actor._id,
        "staff.invited",
        memberId,
        "Staff invitation sent to the mail queue.",
      );
    });
  }
  async function accept(actor: Account, id: string) {
    if (actor.role === "SUPER_ADMIN") throw denied();
    return db.transaction(async (session) => {
      const member = await db.staff.findOneAndUpdate(
        {
          _id: id,
          email: actor.email,
          status: "invited",
          expiresAt: { $gt: new Date() },
        },
        {
          $set: { userId: actor._id, status: "active" },
          $unset: { expiresAt: "" },
        },
        { session },
      );
      if (!member) throw missing();
      const shop = await db.shops.findOneAndUpdate(
        { _id: member.shopId, status: "active" },
        { $currentDate: { updatedAt: true } },
        { session },
      );
      if (!shop) throw denied();
      const max = limits(shop, env.PAYMENT_PROVIDER_MODE)?.staffLimit ?? 0;
      if (
        (await db.staff.countDocuments(
          { shopId: shop._id, status: "active" },
          { session },
        )) > max
      )
        throw denied();
      await db.record(
        session,
        shop._id,
        actor._id,
        "staff.accepted",
        id,
        "A staff member joined your shop.",
      );
      return { shopId: shop._id };
    });
  }
  async function staff(
    actor: Account,
    id: string,
    memberId: string,
    permissions?: Staff["permissions"],
  ) {
    await change(actor, id, "manage", async (shop, session) => {
      const scope = { _id: memberId, shopId: shop._id };
      const member = permissions
        ? await db.staff.findOneAndUpdate(
            scope,
            { $set: { permissions } },
            { session },
          )
        : await db.staff.findOneAndDelete(scope, { session });
      if (!member) throw missing();
      await db.record(
        session,
        id,
        actor._id,
        permissions ? "staff.permissions.updated" : "staff.removed",
        memberId,
        permissions ? "Staff permissions changed." : "Staff access removed.",
      );
    });
  }
  async function ticket(
    actor: Account,
    id: string,
    data: { subject: string; body: string },
  ) {
    await change(actor, id, "support", async (shop, session) => {
      const now = new Date(),
        ticketId = randomUUID();
      await db.support.insertOne(
        {
          ...data,
          _id: ticketId,
          shopId: shop._id,
          createdAt: now,
          updatedAt: now,
          status: "open",
        },
        { session },
      );
      await db.record(
        session,
        id,
        actor._id,
        "support.opened",
        ticketId,
        "Support request received.",
      );
    });
  }
  async function resolve(
    actor: Account,
    id: string,
    ticketId: string,
    reply: string,
  ) {
    admin(actor);
    await db.transaction(async (session) => {
      const ticket = await db.support.findOneAndUpdate(
        { _id: ticketId, shopId: id, status: "open" },
        { $set: { status: "resolved", reply, updatedAt: new Date() } },
        { session },
      );
      if (!ticket) throw missing();
      await db.record(
        session,
        id,
        actor._id,
        "support.resolved",
        ticketId,
        "Support replied to " + ticket.subject,
      );
    });
  }
  async function transition(
    actor: Account,
    id: string,
    action: "approve" | "suspend" | "reactivate",
  ) {
    admin(actor);
    const from = {
      approve: "pending",
      suspend: "active",
      reactivate: "suspended",
    } as const;
    const status = action === "suspend" ? "suspended" : "active";
    await db.transaction(async (session) => {
      const shop = await db.shops.findOneAndUpdate(
        { _id: id, status: from[action] },
        {
          $set: {
            status,
            updatedAt: new Date(),
            ...(action === "approve"
              ? { onboardingStatus: "subscription" as const }
              : {}),
          },
        },
        { session },
      );
      if (!shop) throw conflict();
      await db.record(
        session,
        id,
        actor._id,
        "shop." + action,
        undefined,
        "Shop status changed to " + status + ".",
      );
    });
  }
  async function platform(
    actor: Account,
    page: number,
    kind: "audit" | "support",
  ) {
    admin(actor);
    const skip = (page - 1) * 20;
    if (kind === "support")
      return {
        items: await db.support
          .find({ status: "open" })
          .sort({ createdAt: 1, _id: 1 })
          .skip(skip)
          .limit(20)
          .toArray(),
        total: await db.support.countDocuments({ status: "open" }),
        page,
      };
    return {
      items: await db.audit
        .find()
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(20)
        .toArray(),
      total: await db.audit.countDocuments(),
      page,
    };
  }
  return {
    directory,
    detail,
    create,
    update,
    invite,
    accept,
    staff,
    ticket,
    resolve,
    transition,
    platform,
  };
}
