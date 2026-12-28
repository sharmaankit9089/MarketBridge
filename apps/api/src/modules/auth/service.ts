import {
  randomBytes,
  randomUUID,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { compare, hash } from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { digest, type Account, type Accounts } from "@mb/database";
import type { Settings } from "@mb/config";
import { HttpError } from "../../error.js";

const denied = () =>
  new HttpError(401, "UNAUTHORIZED", "Sign-in required or credentials invalid");
const invalid = () =>
  new HttpError(400, "INVALID_LINK", "This link is invalid or expired");
const after = (ms: number) => new Date(Date.now() + ms);
export const profile = ({ _id, email, name, role, status }: Account) => ({
  id: _id,
  email,
  name,
  role,
  status,
});
export function authService(db: Accounts, env: Settings) {
  const cost = env.NODE_ENV === "test" ? 4 : 12;
  const accessKey = Buffer.from(env.JWT_ACCESS_SECRET);
  const dummy = hash(randomBytes(32).toString("hex"), cost);
  const lifetime = parseInt(env.JWT_REFRESH_EXPIRY) * 86400000;
  const challenge = (kind: "verify" | "reset") => ({
    id: randomUUID(),
    expiresAt: after(
      60000 *
        (kind === "verify"
          ? env.EMAIL_VERIFICATION_EXPIRY_MINUTES
          : env.PASSWORD_RESET_EXPIRY_MINUTES),
    ),
  });
  async function bootstrap() {
    const email = env.SUPER_ADMIN_EMAIL;
    if (!email || !env.SUPER_ADMIN_PASSWORD) return;
    const existing = await db.users.findOne({ email });
    if (existing) {
      if (existing.role !== "SUPER_ADMIN")
        throw new Error("Bootstrap account conflict");
      return;
    }
    await db.users.insertOne({
      _id: randomUUID(),
      name: "MarketBridge Admin",
      email,
      role: "SUPER_ADMIN",
      passwordHash: await hash(env.SUPER_ADMIN_PASSWORD, cost),
      createdAt: new Date(),
      status: "active",
      sessions: [],
    });
  }
  async function register(name: string, email: string, password: string) {
    const verify = challenge("verify"),
      id = randomUUID(),
      passwordHash = await hash(password, cost);
    try {
      await db.transaction(async (session) => {
        await db.users.insertOne(
          {
            _id: id,
            email,
            name,
            passwordHash,
            role: "SHOP_OWNER",
            status: "pending",
            createdAt: new Date(),
            sessions: [],
            verify,
          },
          { session },
        );
        await db.enqueue(session, id, "verify", verify.id);
      });
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === 11000)) throw e;
    }
  }
  async function requestLink(email: string, kind: "verify" | "reset") {
    const value = challenge(kind);
    await db.transaction(async (session) => {
      const user = await db.users.findOneAndUpdate(
        { email, status: kind === "verify" ? "pending" : "active" },
        { $set: { [kind]: value } },
        { session },
      );
      if (user) await db.enqueue(session, user._id, kind, value.id);
    });
  }
  async function verify(token: string) {
    await db.transaction(async (session) => {
      const account = await db.users.findOneAndUpdate(
        {
          status: "pending",
          "verify.hash": digest(token),
          "verify.expiresAt": { $gt: new Date() },
        },
        { $set: { status: "active" }, $unset: { verify: "" } },
        { session },
      );
      if (!account) throw invalid();
      await db.enqueue(session, account._id, "welcome");
    });
  }
  async function replacePassword(
    password: string,
    source: { token: string } | { user: Account; currentPassword: string },
  ) {
    if (
      "user" in source &&
      !(await compare(source.currentPassword, source.user.passwordHash))
    )
      throw denied();
    const passwordHash = await hash(password, cost);
    await db.transaction(async (session) => {
      const filter =
        "token" in source
          ? {
              "reset.hash": digest(source.token),
              "reset.expiresAt": { $gt: new Date() },
            }
          : { _id: source.user._id, passwordHash: source.user.passwordHash };
      const user = await db.users.findOneAndUpdate(
        { status: "active", ...filter },
        { $set: { passwordHash, sessions: [] }, $unset: { reset: "" } },
        { session },
      );
      if (!user) throw invalid();
      await db.enqueue(session, user._id, "changed");
    });
  }
  const sign = (data: string) =>
    createHmac("sha256", env.JWT_REFRESH_SECRET)
      .update(data)
      .digest("base64url");
  function issue(userId: string, sid: string) {
    const data = [userId, sid, randomBytes(32).toString("base64url")].join(".");
    return data + "." + sign(data);
  }
  async function grant(
    user: Account,
    sid: string,
    refresh: string,
    expiresAt: Date,
  ) {
    const accessToken = await new SignJWT({ sid })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(env.JWT_ISSUER)
      .setAudience(env.JWT_AUDIENCE)
      .setSubject(user._id)
      .setIssuedAt()
      .setExpirationTime(env.JWT_ACCESS_EXPIRY)
      .sign(accessKey);
    return { refresh, expiresAt, data: { accessToken, user: profile(user) } };
  }
  async function login(email: string, password: string) {
    const user = await db.users.findOne({ email });
    const valid = await compare(password, user?.passwordHash ?? (await dummy));
    if (!user || !valid || user.status !== "active") throw denied();
    const id = randomUUID(),
      expiresAt = after(lifetime),
      refresh = issue(user._id, id);
    const result = await db.users.updateOne(
      { _id: user._id, status: "active", passwordHash: user.passwordHash },
      {
        $push: {
          sessions: {
            $each: [
              { id, expiresAt, createdAt: new Date(), hash: digest(refresh) },
            ],
            $slice: -10,
          },
        },
      },
    );
    if (!result.matchedCount) throw denied();
    return grant(user, id, refresh, expiresAt);
  }
  async function rotate(token: string) {
    const [uid, id, nonce, sig, ...rest] = token.split(".");
    if (
      !uid ||
      !id ||
      !nonce ||
      !sig ||
      rest.length ||
      !/^[-_a-zA-Z0-9]{43}$/.test(sig) ||
      !timingSafeEqual(
        Buffer.from(sig),
        Buffer.from(sign([uid, id, nonce].join("."))),
      )
    )
      throw denied();
    const refresh = issue(uid, id);
    const user = await db.users.findOneAndUpdate(
      {
        _id: uid,
        status: "active",
        sessions: {
          $elemMatch: {
            id,
            hash: digest(token),
            expiresAt: { $gt: new Date() },
          },
        },
      },
      { $set: { "sessions.$.hash": digest(refresh) } },
    );
    const session = user?.sessions.find((s) => s.id === id);
    if (!user || !session) {
      // Only a previously signed refresh token can revoke this session family.
      await revoke(uid, id);
      throw denied();
    }
    return grant(user, id, refresh, session.expiresAt);
  }
  async function revoke(uid: string, id: string) {
    await db.users.updateOne({ _id: uid }, { $pull: { sessions: { id } } });
  }
  async function authenticate(header?: string) {
    if (!header?.startsWith("Bearer ")) throw denied();
    const { payload } = await jwtVerify(header.slice(7), accessKey, {
      algorithms: ["HS256"],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      requiredClaims: ["exp", "sub", "sid"],
    }).catch(() => {
      throw denied();
    });
    if (typeof payload.sid !== "string" || !payload.sub) throw denied();
    const user = await db.users.findOne({
      _id: payload.sub,
      status: "active",
      sessions: {
        $elemMatch: { id: payload.sid, expiresAt: { $gt: new Date() } },
      },
    });
    if (!user) throw denied();
    return { user, id: payload.sid };
  }
  async function setStatus(
    actor: Account,
    target: string,
    status: "active" | "suspended",
  ) {
    if (actor.role !== "SUPER_ADMIN")
      throw new HttpError(403, "FORBIDDEN", "Access denied");
    const result = await db.users.updateOne(
      {
        _id: target,
        role: { $ne: "SUPER_ADMIN" },
        status: status === "active" ? "suspended" : "active",
      },
      { $set: { status, sessions: [] }, $unset: { reset: "" } },
    );
    if (!result.matchedCount)
      throw new HttpError(
        409,
        "INVALID_TRANSITION",
        "Account cannot change status",
      );
  }
  return {
    bootstrap,
    register,
    requestLink,
    verify,
    replacePassword,
    login,
    rotate,
    revoke,
    authenticate,
    setStatus,
  };
}
export type Auth = ReturnType<typeof authService>;
