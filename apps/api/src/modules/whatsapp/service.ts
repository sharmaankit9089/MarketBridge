import { randomBytes, randomUUID } from "node:crypto";
import type { Settings } from "@mb/config";
import { digest, type Accounts, type WhatsAppAccount } from "@mb/database";
import type { Auth } from "../auth/service.js";
import { HttpError } from "../../error.js";
import {
  MetaWhatsAppProvider,
  MockWhatsAppProvider,
  mockAssets,
  type SignupResult,
  type WhatsAppProvider,
} from "./provider.js";
import { vault } from "./crypto.js";
type Identity = Awaited<ReturnType<Auth["authenticate"]>>;
const unavailable = () =>
  new HttpError(
    403,
    "FORBIDDEN",
    "Only the active shop owner can manage WhatsApp",
  );
const busy = () =>
  new HttpError(
    409,
    "CONNECTION_CONFLICT",
    "Phone or business already linked, or another operation is running",
  );
const stale = () =>
  new HttpError(400, "SIGNUP_EXPIRED", "Restart WhatsApp signup");
const invalid = () =>
  new HttpError(
    502,
    "META_UNAVAILABLE",
    "WhatsApp could not confirm this operation. Check permissions and reconnect.",
  );
const context = (a: WhatsAppAccount) =>
  ["whatsapp", a.mode, a.shopId, a.wabaId, a.phoneNumberId].join(":");
export function connections(
  env: Settings,
  db: Accounts,
  provider: WhatsAppProvider = env.WHATSAPP_PROVIDER_MODE === "live"
    ? new MetaWhatsAppProvider(env)
    : new MockWhatsAppProvider(),
) {
  const box = vault(env.DATA_ENCRYPTION_KEY),
    mode = env.WHATSAPP_PROVIDER_MODE;
  async function owner({ user }: Identity, shopId: string) {
    const shop = await db.shops.findOne({
      _id: shopId,
      ownerId: user._id,
      status: "active",
    });
    if (!shop || user.role !== "SHOP_OWNER") throw unavailable();
  }
  async function view(actor: Identity, shopId: string) {
    await owner(actor, shopId);
    const row = await db.whatsapp.findOne({ shopId });
    const expired = row?.expiresAt && row.expiresAt <= new Date();
    return {
      mode,
      ...(mode === "live"
        ? {
            appId: env.META_APP_ID,
            configId: env.META_EMBEDDED_SIGNUP_CONFIG_ID,
            version: env.META_GRAPH_API_VERSION,
          }
        : {}),
      account: row
        ? {
            wabaId: row.wabaId,
            phoneNumberId: row.phoneNumberId,
            displayPhoneNumber: row.displayPhoneNumber,
            checkedAt: row.checkedAt,
            expiresAt: row.expiresAt,
            status: expired || row.mode !== mode ? "attention" : row.status,
            quality: row.quality,
            limit: row.limit,
            coexistence: row.coexistence,
          }
        : null,
    };
  }
  async function start(actor: Identity, shopId: string) {
    await owner(actor, shopId);
    const state = randomBytes(32).toString("base64url"),
      code = randomBytes(32).toString("base64url");
    const match = { shopId, userId: actor.user._id, sessionId: actor.id, mode };
    await db.signups.deleteMany(match);
    await db.signups.insertOne({
      ...match,
      _id: digest(state),
      expiresAt: new Date(Date.now() + 300000),
      ...(mode === "mock" ? { mockCode: digest(code) } : {}),
    });
    return {
      state,
      ...(mode === "mock" ? { mock: { code, ...mockAssets(shopId) } } : {}),
    };
  }
  async function mutate(
    actor: Identity,
    shopId: string,
    work: (row: WhatsAppAccount | null) => Promise<void>,
  ) {
    await owner(actor, shopId);
    const lock = randomUUID();
    const acquired = await db.operations
      .findOneAndUpdate(
        {
          _id: shopId,
          $or: [
            { expiresAt: { $lte: new Date() } },
            { expiresAt: { $exists: false } },
          ],
        },
        { $set: { lock, expiresAt: new Date(Date.now() + 300000) } },
        { upsert: true, returnDocument: "after" },
      )
      .catch(() => null);
    if (!acquired) throw busy();
    try {
      await work(await db.whatsapp.findOne({ shopId }));
      return await view(actor, shopId);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof Error && "code" in e && e.code === 11000) throw busy();
      throw invalid();
    } finally {
      await db.operations.deleteOne({ _id: shopId, lock });
    }
  }
  async function save(
    actor: Identity,
    row: WhatsAppAccount,
    action: string,
    remove = false,
  ) {
    await db.transaction(async (session) => {
      const active = !remove && row.status === "connected";
      const shop = await db.shops.findOneAndUpdate(
        { _id: row.shopId, ownerId: actor.user._id, status: "active" },
        {
          $set: {
            integrationStatus: active ? "connected" : "disconnected",
            updatedAt: new Date(),
          },
        },
        { session },
      );
      if (!shop) throw unavailable();
      const match = {
        _id: row._id,
        shopId: row.shopId,
        revision: row.revision,
      };
      const result = remove
        ? await db.whatsapp.findOneAndDelete(match, { session })
        : await db.whatsapp.findOneAndReplace(match, row, { session });
      if (!result) throw busy();
      if (remove) await db.qr.deleteOne({ shopId: row.shopId }, { session });
      if (remove)
        await db.signups.deleteMany({ shopId: row.shopId }, { session });
      await db.record(
        session,
        row.shopId,
        actor.user._id,
        "whatsapp." + action,
        row._id,
        remove
          ? "WhatsApp disconnected."
          : active
            ? "WhatsApp connection confirmed."
            : "WhatsApp needs attention.",
      );
    });
  }
  async function complete(
    actor: Identity,
    shopId: string,
    state: string,
    input: SignupResult,
  ) {
    return mutate(actor, shopId, async (previous) => {
      const signup = await db.signups.findOneAndDelete({
        _id: digest(state),
        shopId,
        sessionId: actor.id,
        userId: actor.user._id,
        mode,
        expiresAt: { $gt: new Date() },
      });
      if (
        !signup ||
        (mode === "mock" && signup.mockCode !== digest(input.code))
      )
        throw stale();
      const grant = await provider.exchange(shopId, input);
      if (
        previous &&
        (previous.wabaId !== grant.wabaId ||
          previous.phoneNumberId !== grant.phoneNumberId ||
          previous.mode !== mode)
      )
        throw busy();
      const row: WhatsAppAccount = {
        _id: previous?._id ?? randomUUID(),
        revision: randomUUID(),
        shopId,
        mode,
        wabaId: grant.wabaId,
        phoneNumberId: grant.phoneNumberId,
        displayPhoneNumber: previous?.displayPhoneNumber ?? "",
        coexistence: grant.coexistence,
        expiresAt: grant.expiresAt,
        encryptedToken: "",
        checkedAt: new Date(),
        status: "connecting",
        limit: null,
        quality: null,
      };
      row.encryptedToken = box.seal(grant.token, context(row));
      // Reserve both unique Graph identifiers before changing the provider subscription.
      await db.transaction(async (session) => {
        const authorized = await db.shops.updateOne(
          { _id: shopId, ownerId: actor.user._id, status: "active" },
          {
            $set: { integrationStatus: "disconnected", updatedAt: new Date() },
          },
          { session },
        );
        if (!authorized.matchedCount) throw unavailable();
        await db.whatsapp.replaceOne({ shopId }, row, {
          session,
          upsert: true,
        });
        await db.record(
          session,
          shopId,
          actor.user._id,
          "whatsapp.connecting",
          row._id,
        );
      });
      try {
        await provider.activate(grant, input.pin);
        const { healthy, ...details } = await provider.details(grant);
        Object.assign(row, details);
        row.status = healthy ? "connected" : "attention";
      } catch {
        row.status = "attention";
        await save(actor, row, "connection_failed");
        throw invalid();
      }
      await save(actor, row, previous ? "reconnected" : "connected");
    });
  }
  async function manage(
    actor: Identity,
    shopId: string,
    action: "health" | "disconnect",
    localOnly = false,
  ) {
    return mutate(actor, shopId, async (row) => {
      if (!row) throw new HttpError(404, "NOT_CONNECTED", "No account linked");
      if (localOnly && action === "disconnect")
        return save(actor, row, "removed_locally", true);
      if (row.mode !== mode) throw busy();
      try {
        if (
          !row.encryptedToken ||
          (row.expiresAt && row.expiresAt <= new Date())
        )
          throw stale();
        const credentials = {
          wabaId: row.wabaId,
          phoneNumberId: row.phoneNumberId,
          token: box.open(row.encryptedToken, context(row)),
        };
        if (action === "disconnect") {
          await provider.disconnect(credentials);
          await save(actor, row, "disconnected", true);
          return;
        }
        const { healthy, ...details } = await provider.details(credentials);
        Object.assign(row, details);
        row.status = healthy ? "connected" : "attention";
      } catch {
        if (action === "disconnect") throw invalid();
        row.status = "attention";
      }
      row.checkedAt = new Date();
      await save(actor, row, "health");
    });
  }
  return { view, start, complete, manage };
}
