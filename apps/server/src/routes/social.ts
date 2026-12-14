// Sharing and fun: invite links, guest accounts and emoji reactions.
import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  createInviteInput,
  guestInput,
  reactionInput,
  type Card,
  type Invite,
  type InvitePreview,
  type Theme,
} from "@flowboard/shared";
import { boardInvites, boardMembers, boards, cardReactions, cards, users } from "../db/schema.js";
import { idParam, notFound, parse } from "../http.js";
import { colorFor } from "../auth.js";
import { emit, iso, loadCard, logActivity, requireRole, userFields, type Ctx } from "../model.js";
import { actorFrom } from "./boards.js";

const tokenParam = z.object({ token: z.string().min(10).max(64) });
const inviteParams = z.object({ id: z.uuid(), token: z.string().min(10).max(64) });

const toInvite = (r: { token: string; role: "editor" | "viewer"; createdAt: Date }): Invite => ({
  ...r,
  createdAt: iso(r.createdAt),
});

export function socialRoutes(app: FastifyInstance, ctx: Ctx) {
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

  // ------------------------------------------------------------ guest accounts

  // Lets a friend who opened an invite link join with just a name. The
  // account has no usable password: it lives as long as its session cookie.
  app.post("/api/auth/guest", limited(10), async (req, reply) => {
    const { name } = parse(guestInput, req.body);
    const email = `guest-${randomUUID()}@guest.flowboard.local`;
    const [user] = await ctx.db
      .insert(users)
      .values({
        email,
        name,
        guest: true,
        color: colorFor(email),
        passwordHash: await ctx.auth.hashPassword(randomBytes(24).toString("hex")),
      })
      .returning(userFields);
    await ctx.auth.issue(reply, user!.id);
    return reply.status(201).send({ user });
  });

  // ------------------------------------------------------------- invite links

  app.get("/api/boards/:id/invites", async (req) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id } = parse(idParam, req.params);
    await requireRole(ctx.db, id, userId, "owner");
    const rows = await ctx.db
      .select({ token: boardInvites.token, role: boardInvites.role, createdAt: boardInvites.createdAt })
      .from(boardInvites)
      .where(and(eq(boardInvites.boardId, id), isNull(boardInvites.revokedAt)));
    return { invites: rows.map(toInvite) };
  });

  // Returns the board's active link for the role, creating it if needed.
  app.post("/api/boards/:id/invites", async (req, reply) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id } = parse(idParam, req.params);
    const { role } = parse(createInviteInput, req.body ?? {});
    await requireRole(ctx.db, id, userId, "owner");
    const fields = { token: boardInvites.token, role: boardInvites.role, createdAt: boardInvites.createdAt };
    const active = and(
      eq(boardInvites.boardId, id),
      eq(boardInvites.role, role),
      isNull(boardInvites.revokedAt),
    );
    const [existing] = await ctx.db.select(fields).from(boardInvites).where(active);
    if (existing) return { invite: toInvite(existing) };
    const [created] = await ctx.db
      .insert(boardInvites)
      .values({ token: randomBytes(18).toString("base64url"), boardId: id, role, createdBy: userId })
      .onConflictDoNothing()
      .returning(fields);
    // Lost a race with a concurrent request: return the link it created.
    const invite = created ?? (await ctx.db.select(fields).from(boardInvites).where(active))[0]!;
    return reply.status(201).send({ invite: toInvite(invite) });
  });

  app.delete("/api/boards/:id/invites/:token", async (req, reply) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id, token } = parse(inviteParams, req.params);
    await requireRole(ctx.db, id, userId, "owner");
    await ctx.db
      .update(boardInvites)
      .set({ revokedAt: new Date() })
      .where(and(eq(boardInvites.boardId, id), eq(boardInvites.token, token)));
    return reply.status(204).send();
  });

  async function activeInvite(token: string) {
    const [row] = await ctx.db
      .select({
        boardId: boardInvites.boardId,
        role: boardInvites.role,
        title: boards.title,
        emoji: boards.emoji,
        theme: boards.theme,
        invitedBy: users.name,
      })
      .from(boardInvites)
      .innerJoin(boards, eq(boards.id, boardInvites.boardId))
      .innerJoin(users, eq(users.id, boardInvites.createdBy))
      .where(and(eq(boardInvites.token, token), isNull(boardInvites.revokedAt)));
    if (!row) throw notFound("This invite link is invalid or was turned off");
    return row;
  }

  // Public: shows what the link leads to before signing in.
  app.get("/api/invites/:token", limited(30), async (req) => {
    const { token } = parse(tokenParam, req.params);
    const inv = await activeInvite(token);
    const [{ count }] = (await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(boardMembers)
      .where(eq(boardMembers.boardId, inv.boardId))) as [{ count: number }];
    const preview: InvitePreview = {
      board: { id: inv.boardId, title: inv.title, emoji: inv.emoji, theme: inv.theme as Theme },
      role: inv.role,
      invitedBy: inv.invitedBy,
      memberCount: count,
    };
    return { invite: preview };
  });

  app.post("/api/invites/:token/accept", limited(30), async (req) => {
    const actor = await actorFrom(ctx, req);
    const { token } = parse(tokenParam, req.params);
    const inv = await activeInvite(token);
    // Existing members keep their role: a viewer link never downgrades anyone.
    const inserted = await ctx.db
      .insert(boardMembers)
      .values({ boardId: inv.boardId, userId: actor.userId, role: inv.role })
      .onConflictDoNothing()
      .returning({ role: boardMembers.role });
    if (inserted.length) {
      const [user] = await ctx.db.select(userFields).from(users).where(eq(users.id, actor.userId));
      await emit(ctx, inv.boardId, actor, { type: "member.upserted", member: { ...user!, role: inv.role } });
      await logActivity(ctx, inv.boardId, actor, "member.joined", "joined the board with an invite link");
    }
    return { boardId: inv.boardId, joined: inserted.length > 0 };
  });

  // ---------------------------------------------------------------- reactions

  // Toggles the caller's reaction. Viewers can react too.
  app.post("/api/cards/:id/reactions", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const { emoji } = parse(reactionInput, req.body);
    const [meta] = await ctx.db.select({ boardId: cards.boardId }).from(cards).where(eq(cards.id, id));
    if (!meta) throw notFound("Card not found");
    await requireRole(ctx.db, meta.boardId, actor.userId, "viewer");
    await ctx.db.transaction(async (tx) => {
      const mine = and(
        eq(cardReactions.cardId, id),
        eq(cardReactions.userId, actor.userId),
        eq(cardReactions.emoji, emoji),
      );
      const removed = await tx.delete(cardReactions).where(mine).returning({ emoji: cardReactions.emoji });
      if (!removed.length) await tx.insert(cardReactions).values({ cardId: id, userId: actor.userId, emoji });
      await tx
        .update(cards)
        .set({ version: sql`${cards.version} + 1` })
        .where(eq(cards.id, id));
    });
    const card: Card = await loadCard(ctx.db, id);
    await emit(ctx, card.boardId, actor, { type: "card.upserted", card });
    return { card };
  });
}
