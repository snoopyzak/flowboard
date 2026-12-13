import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { loginInput, registerInput } from "@flowboard/shared";
import { users } from "../db/schema.js";
import { HttpError, parse } from "../http.js";
import { colorFor } from "../auth.js";
import { loadUser, userFields, type Ctx } from "../model.js";

// Comparing against a real hash when the email is unknown keeps the response
// time the same as for a wrong password, so emails can't be enumerated.
let dummyHash: Promise<string> | null = null;

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/auth/register", limited, async (req, reply) => {
    const input = parse(registerInput, req.body);
    const [existing] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (existing) throw new HttpError(409, "An account with this email already exists");
    const [user] = await ctx.db
      .insert(users)
      .values({
        email: input.email,
        name: input.name,
        color: colorFor(input.email),
        passwordHash: await ctx.auth.hashPassword(input.password),
      })
      .returning(userFields);
    await ctx.auth.issue(reply, user!.id);
    return reply.status(201).send({ user });
  });

  app.post("/api/auth/login", limited, async (req, reply) => {
    const input = parse(loginInput, req.body);
    const [row] = await ctx.db
      .select({ ...userFields, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, input.email));
    dummyHash ??= ctx.auth.hashPassword("not-a-real-password");
    const ok = await ctx.auth.verifyPassword(input.password, row?.passwordHash ?? (await dummyHash));
    if (!row || !ok) throw new HttpError(401, "Wrong email or password");
    await ctx.auth.issue(reply, row.id);
    const { passwordHash: _, ...user } = row;
    return { user };
  });

  app.post("/api/auth/logout", async (_req, reply) => {
    ctx.auth.clear(reply);
    return reply.status(204).send();
  });

  app.get("/api/auth/me", async (req) => {
    const id = await ctx.auth.requireUserId(req);
    try {
      return { user: await loadUser(ctx.db, id) };
    } catch {
      throw new HttpError(401, "Please sign in"); // account deleted since the cookie was issued
    }
  });
}
