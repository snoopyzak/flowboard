// Boards, columns, members and the activity log.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { z } from "zod";
import {
  addMemberInput,
  createBoardInput,
  createColumnInput,
  moveColumnInput,
  updateBoardInput,
  updateColumnInput,
  updateMemberInput,
  type Board,
  type BoardSummary,
  type Theme,
} from "@flowboard/shared";
import { boardMembers, boards, cards, columns, users } from "../db/schema.js";
import { HttpError, idParam, notFound, parse } from "../http.js";
import {
  emit,
  iso,
  loadActivity,
  loadCard,
  loadCards,
  loadColumn,
  loadColumns,
  loadMembers,
  logActivity,
  positionFor,
  requireRole,
  userFields,
  type Actor,
  type Ctx,
} from "../model.js";

const TEMPLATES: Record<string, string[]> = {
  empty: [],
  kanban: ["To do", "In progress", "Review", "Done"],
  sprint: ["Backlog", "Sprint", "In progress", "Done"],
};

export async function actorFrom(ctx: Ctx, req: FastifyRequest): Promise<Actor> {
  const userId = await ctx.auth.requireUserId(req);
  const header = req.headers["x-client-id"];
  const clientId = typeof header === "string" ? header.slice(0, 64) : null;
  return { userId, clientId };
}

export function boardRoutes(app: FastifyInstance, ctx: Ctx) {
  // ------------------------------------------------------------------ boards

  app.get("/api/boards", async (req) => {
    const userId = await ctx.auth.requireUserId(req);
    const rows = await ctx.db
      .select({
        id: boards.id,
        title: boards.title,
        description: boards.description,
        theme: boards.theme,
        emoji: boards.emoji,
        role: boardMembers.role,
        updatedAt: boards.updatedAt,
        cardCount: sql<number>`(select count(*)::int from cards c where c.board_id = "boards"."id")`.mapWith(
          Number,
        ),
      })
      .from(boards)
      .innerJoin(boardMembers, and(eq(boardMembers.boardId, boards.id), eq(boardMembers.userId, userId)))
      .orderBy(desc(boards.updatedAt));
    const ids = rows.map((r) => r.id);
    const members = ids.length
      ? await ctx.db
          .select({ boardId: boardMembers.boardId, ...userFields })
          .from(boardMembers)
          .innerJoin(users, eq(users.id, boardMembers.userId))
          .where(inArray(boardMembers.boardId, ids))
          .orderBy(asc(boardMembers.createdAt))
      : [];
    const result: BoardSummary[] = rows.map((r) => ({
      ...r,
      theme: r.theme as Theme,
      updatedAt: iso(r.updatedAt),
      members: members.filter((m) => m.boardId === r.id).map(({ boardId: _, ...u }) => u),
    }));
    return { boards: result };
  });

  app.post("/api/boards", async (req, reply) => {
    const userId = await ctx.auth.requireUserId(req);
    const input = parse(createBoardInput, req.body);
    const id = await ctx.db.transaction(async (tx) => {
      const [board] = await tx
        .insert(boards)
        .values({
          title: input.title,
          description: input.description,
          theme: input.theme,
          emoji: input.emoji,
          ownerId: userId,
        })
        .returning({ id: boards.id });
      await tx.insert(boardMembers).values({ boardId: board!.id, userId, role: "owner" });
      const titles = TEMPLATES[input.template] ?? [];
      const keys = generateNKeysBetween(null, null, titles.length);
      if (titles.length) {
        await tx
          .insert(columns)
          .values(titles.map((title, i) => ({ boardId: board!.id, title, position: keys[i]! })));
      }
      return board!.id;
    });
    return reply.status(201).send({ board: await loadBoard(ctx, id, userId) });
  });

  app.get("/api/boards/:id", async (req) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id } = parse(idParam, req.params);
    return { board: await loadBoard(ctx, id, userId) };
  });

  app.patch("/api/boards/:id", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const input = parse(updateBoardInput, req.body);
    await requireRole(ctx.db, id, actor.userId, "owner");
    const [b] = await ctx.db
      .update(boards)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(boards.id, id))
      .returning({
        id: boards.id,
        title: boards.title,
        description: boards.description,
        theme: boards.theme,
        emoji: boards.emoji,
      });
    const board = { ...b!, theme: b!.theme as Theme };
    await emit(ctx, id, actor, { type: "board.updated", board });
    if (input.title) await logActivity(ctx, id, actor, "board.renamed", `renamed the board to “${b!.title}”`);
    return { board };
  });

  app.delete("/api/boards/:id", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    await requireRole(ctx.db, id, actor.userId, "owner");
    await ctx.db.delete(boards).where(eq(boards.id, id));
    await emit(ctx, id, actor, { type: "board.deleted", boardId: id });
    return reply.status(204).send();
  });

  app.get("/api/boards/:id/activity", async (req) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id } = parse(idParam, req.params);
    await requireRole(ctx.db, id, userId, "viewer");
    return { activity: await loadActivity(ctx.db, id) };
  });

  // ----------------------------------------------------------------- columns

  app.post("/api/boards/:id/columns", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id: boardId } = parse(idParam, req.params);
    const input = parse(createColumnInput, req.body);
    await requireRole(ctx.db, boardId, actor.userId, "editor");
    const columnId = await ctx.db.transaction(async (tx) => {
      await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, boardId)).for("update");
      const position = await positionFor(tx, { kind: "columns", boardId }, input.afterId ?? null, null);
      const [col] = await tx
        .insert(columns)
        .values({ boardId, title: input.title, position })
        .returning({ id: columns.id });
      return col!.id;
    });
    const column = await loadColumn(ctx.db, columnId);
    await emit(ctx, boardId, actor, { type: "column.upserted", column });
    await logActivity(ctx, boardId, actor, "column.created", `added the list “${column.title}”`);
    return reply.status(201).send({ column });
  });

  app.patch("/api/columns/:id", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const input = parse(updateColumnInput, req.body);
    const current = await loadColumn(ctx.db, id);
    await requireRole(ctx.db, current.boardId, actor.userId, "editor");
    await ctx.db.update(columns).set(input).where(eq(columns.id, id));
    const column = await loadColumn(ctx.db, id);
    await emit(ctx, column.boardId, actor, { type: "column.upserted", column });
    if (input.title && input.title !== current.title) {
      await logActivity(
        ctx,
        column.boardId,
        actor,
        "column.renamed",
        `renamed “${current.title}” to “${column.title}”`,
      );
    }
    return { column };
  });

  app.post("/api/columns/:id/move", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const input = parse(moveColumnInput, req.body);
    const current = await loadColumn(ctx.db, id);
    await requireRole(ctx.db, current.boardId, actor.userId, "editor");
    await ctx.db.transaction(async (tx) => {
      await tx.select({ id: boards.id }).from(boards).where(eq(boards.id, current.boardId)).for("update");
      const position = await positionFor(
        tx,
        { kind: "columns", boardId: current.boardId },
        input.beforeId,
        input.afterId,
        id,
      );
      await tx.update(columns).set({ position }).where(eq(columns.id, id));
    });
    const column = await loadColumn(ctx.db, id);
    await emit(ctx, column.boardId, actor, { type: "column.upserted", column });
    return { column };
  });

  app.delete("/api/columns/:id", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const column = await loadColumn(ctx.db, id);
    await requireRole(ctx.db, column.boardId, actor.userId, "editor");
    await ctx.db.delete(columns).where(eq(columns.id, id));
    await emit(ctx, column.boardId, actor, { type: "column.deleted", columnId: id });
    await logActivity(ctx, column.boardId, actor, "column.deleted", `deleted the list “${column.title}”`);
    return reply.status(204).send();
  });

  // ----------------------------------------------------------------- members

  const memberParams = z.object({ id: z.uuid(), userId: z.uuid() });

  app.post("/api/boards/:id/members", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id: boardId } = parse(idParam, req.params);
    const input = parse(addMemberInput, req.body);
    await requireRole(ctx.db, boardId, actor.userId, "owner");
    const [user] = await ctx.db.select(userFields).from(users).where(eq(users.email, input.email));
    if (!user) throw notFound("No Flowboard account uses this email yet");
    const existing = (await loadMembers(ctx.db, boardId)).find((m) => m.id === user.id);
    if (existing?.role === "owner") throw new HttpError(400, "The owner is already a member");
    await ctx.db
      .insert(boardMembers)
      .values({ boardId, userId: user.id, role: input.role })
      .onConflictDoUpdate({ target: [boardMembers.boardId, boardMembers.userId], set: { role: input.role } });
    const member = { ...user, role: input.role };
    await emit(ctx, boardId, actor, { type: "member.upserted", member });
    await logActivity(ctx, boardId, actor, "member.added", `added ${user.name} as ${input.role}`);
    return reply.status(existing ? 200 : 201).send({ member });
  });

  app.patch("/api/boards/:id/members/:userId", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id: boardId, userId } = parse(memberParams, req.params);
    const input = parse(updateMemberInput, req.body);
    await requireRole(ctx.db, boardId, actor.userId, "owner");
    const member = (await loadMembers(ctx.db, boardId)).find((m) => m.id === userId);
    if (!member) throw notFound("Member not found");
    if (member.role === "owner") throw new HttpError(400, "The owner's role can't be changed");
    await ctx.db
      .update(boardMembers)
      .set({ role: input.role })
      .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, userId)));
    const updated = { ...member, role: input.role };
    await emit(ctx, boardId, actor, { type: "member.upserted", member: updated });
    return { member: updated };
  });

  app.delete("/api/boards/:id/members/:userId", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id: boardId, userId } = parse(memberParams, req.params);
    const leaving = userId === actor.userId;
    await requireRole(ctx.db, boardId, actor.userId, leaving ? "viewer" : "owner");
    const member = (await loadMembers(ctx.db, boardId)).find((m) => m.id === userId);
    if (!member) throw notFound("Member not found");
    if (member.role === "owner")
      throw new HttpError(400, "The owner can't leave the board; delete it instead");
    await ctx.db
      .delete(boardMembers)
      .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, userId)));
    const unassigned = await ctx.db
      .update(cards)
      .set({ assigneeId: null, version: sql`${cards.version} + 1`, updatedAt: new Date() })
      .where(and(eq(cards.boardId, boardId), eq(cards.assigneeId, userId)))
      .returning({ id: cards.id });
    await emit(ctx, boardId, actor, { type: "member.removed", userId });
    for (const { id } of unassigned)
      await emit(ctx, boardId, actor, { type: "card.upserted", card: await loadCard(ctx.db, id) });
    await logActivity(
      ctx,
      boardId,
      actor,
      "member.removed",
      leaving ? "left the board" : `removed ${member.name}`,
    );
    return reply.status(204).send();
  });
}

export async function loadBoard(ctx: Ctx, boardId: string, userId: string): Promise<Board> {
  const role = await requireRole(ctx.db, boardId, userId, "viewer");
  const [b] = await ctx.db
    .select({
      id: boards.id,
      title: boards.title,
      description: boards.description,
      theme: boards.theme,
      emoji: boards.emoji,
    })
    .from(boards)
    .where(eq(boards.id, boardId));
  if (!b) throw notFound("Board not found");
  const [members, cols, cardList] = await Promise.all([
    loadMembers(ctx.db, boardId),
    loadColumns(ctx.db, boardId),
    loadCards(ctx.db, boardId),
  ]);
  return { ...b, theme: b.theme as Theme, role, members, columns: cols, cards: cardList };
}
