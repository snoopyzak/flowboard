import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import type { FastifyReply, FastifyRequest } from "fastify";
import { HttpError } from "./http.js";

export const SESSION_COOKIE = "fb_session";
const SESSION_TTL_SECONDS = 7 * 24 * 3600;

export interface AuthConfig {
  jwtSecret: string;
  cookieSecure: boolean;
}

export class Auth {
  private readonly key: Uint8Array;

  constructor(private readonly cfg: AuthConfig) {
    this.key = new TextEncoder().encode(cfg.jwtSecret);
  }

  hashPassword(password: string) {
    return bcrypt.hash(password, 10);
  }

  verifyPassword(password: string, hash: string) {
    return bcrypt.compare(password, hash);
  }

  async issue(reply: FastifyReply, userId: string) {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
      .sign(this.key);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, // not readable from JavaScript: XSS can't steal the session
      sameSite: "lax", // not sent on cross-site POSTs: blocks CSRF
      secure: this.cfg.cookieSecure,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
  }

  clear(reply: FastifyReply) {
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
  }

  /** Returns the user id from the session cookie, or null. */
  async userIdFrom(req: FastifyRequest): Promise<string | null> {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, this.key, { algorithms: ["HS256"] });
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }

  async requireUserId(req: FastifyRequest): Promise<string> {
    const id = await this.userIdFrom(req);
    if (!id) throw new HttpError(401, "Please sign in");
    return id;
  }
}

const COLORS = ["#6366f1", "#ec4899", "#f59e0b", "#10b981", "#06b6d4", "#8b5cf6", "#ef4444", "#84cc16"];

export function colorFor(email: string) {
  let h = 0;
  for (const ch of email) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}
