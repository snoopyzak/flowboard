// Cards and comments.
import type { FastifyInstance } from "fastify";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  createCardInput,
  createCommentInput,
  moveCardInput,
  updateCardInput,
  type Comment,
} from "@flowboard/shared";
import { boards, cards, columns, comments, users } from "../db/schema.js";
import type { Tx } from "../db/index.js";
import { HttpError, conflict, idParam, notFound, parse } from "../http.js";
import {
  emit,
  iso,
  loadCard,
  loadMembers,
  lockColumn,
  logActivity,
  positionFor,
  requireRole,
  userFields,
  type Ctx,
} from "../model.js";
import { actorFrom } from "./boards.js";

async function cardMeta(tx: Ctx["db"] | Tx, id: string) {
  const [row] = await tx
    .select({
      boardId: cards.boardId,
      columnId: cards.columnId,
      title: cards.title,
      version: cards.version,
      assigneeId: cards.assigneeId,
      dueDate: cards.dueDate,
      labels: cards.labels,
    })
    .from(cards)
    .where(eq(cards.id, id));
  if (!row) throw notFound("Card not found");
  return row;
}

/** Rejects the operation if the column is at its work-in-progress limit. */
async function checkWipLimit(tx: Tx, columnId: string, movingCardId: string | null) {
  const [col] = await tx
    .select({
      title: columns.title,
      wipLimit: columns.wipLimit,
      count: sql<number>`(select count(*)::int from cards c where c.column_id = "columns"."id"
        ${movingCardId ? sql`and c.id <> ${movingCardId}` : sql``})`.mapWith(Number),
    })
    .from(columns)
    .where(eq(columns.id, columnId));
  if (col?.wipLimit != null && col.count >= col.wipLimit) {
    throw conflict(`“${col.title}” is at its limit of ${col.wipLimit} cards`);
  }
}

const touchBoard = (tx: Tx, boardId: string) =>
  tx.update(boards).set({ updatedAt: new Date() }).where(eq(boards.id, boardId));

export function cardRoutes(app: FastifyInstance, ctx: Ctx) {
  app.post("/api/boards/:id/cards", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id: boardId } = parse(idParam, req.params);
    const input = parse(createCardInput, req.body);
    await requireRole(ctx.db, boardId, actor.userId, "editor");
    const cardId = await ctx.db.transaction(async (tx) => {
      const col = await lockColumn(tx, input.columnId);
      if (col.boardId !== boardId) throw notFound("Column not found");
      await checkWipLimit(tx, input.columnId, null);
      const position = await positionFor(tx, { kind: "cards", columnId: input.columnId }, null, null);
      const [card] = await tx
        .insert(cards)
        .values({
          boardId,
          columnId: input.columnId,
          title: input.title,
          description: input.description,
          labels: input.labels,
          position,
          createdBy: actor.userId,
        })
        .returning({ id: cards.id });
      await touchBoard(tx, boardId);
      return card!.id;
    });
    const card = await loadCard(ctx.db, cardId);
    await emit(ctx, boardId, actor, { type: "card.upserted", card });
    await logActivity(ctx, boardId, actor, "card.created", `created “${card.title}”`);
    return reply.status(201).send({ card });
  });

  app.patch("/api/cards/:id", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const { expectedVersion, ...changes } = parse(updateCardInput, req.body);
    const before = await cardMeta(ctx.db, id);
    await requireRole(ctx.db, before.boardId, actor.userId, "editor");

    if (changes.assigneeId) {
      const members = await loadMembers(ctx.db, before.boardId);
      if (!members.some((m) => m.id === changes.assigneeId)) {
        throw new HttpError(400, "The assignee must be a member of the board");
      }
    }
    const updated = await ctx.db.transaction(async (tx) => {
      // Compare-and-set on the version: if two people edit the same card at
      // once, the second save is rejected instead of silently overwriting.
      const where =
        expectedVersion === undefined
          ? eq(cards.id, id)
          : and(eq(cards.id, id), eq(cards.version, expectedVersion));
      const rows = await tx
        .update(cards)
        .set({ ...changes, version: sql`${cards.version} + 1`, updatedAt: new Date() })
        .where(where)
        .returning({ id: cards.id });
      if (rows.length) await touchBoard(tx, before.boardId);
      return rows.length > 0;
    });
    const card = await loadCard(ctx.db, id);
    if (!updated) {
      throw new HttpError(409, "Someone else changed this card. Review their changes and try again.", {
        card,
      });
    }
    await emit(ctx, card.boardId, actor, { type: "card.upserted", card });

    if (changes.title && changes.title !== before.title) {
      await logActivity(
        ctx,
        card.boardId,
        actor,
        "card.renamed",
        `renamed “${before.title}” to “${card.title}”`,
      );
    }
    if (changes.assigneeId !== undefined && changes.assigneeId !== before.assigneeId) {
      const [who] = changes.assigneeId
        ? await ctx.db.select({ name: users.name }).from(users).where(eq(users.id, changes.assigneeId))
        : [];
      await logActivity(
        ctx,
        card.boardId,
        actor,
        "card.assigned",
        who ? `assigned “${card.title}” to ${who.name}` : `unassigned “${card.title}”`,
      );
    }
    if (changes.dueDate !== undefined && changes.dueDate !== before.dueDate) {
      await logActivity(
        ctx,
        card.boardId,
        actor,
        "card.due",
        changes.dueDate
          ? `set “${card.title}” due ${changes.dueDate}`
          : `removed the due date of “${card.title}”`,
      );
    }
    return { card };
  });

  app.post("/api/cards/:id/move", async (req) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const input = parse(moveCardInput, req.body);
    const before = await cardMeta(ctx.db, id);
    await requireRole(ctx.db, before.boardId, actor.userId, "editor");

    await ctx.db.transaction(async (tx) => {
      const col = await lockColumn(tx, input.columnId);
      if (col.boardId !== before.boardId) throw notFound("Column not found");
      if (input.columnId !== before.columnId) await checkWipLimit(tx, input.columnId, id);
      const position = await positionFor(
        tx,
        { kind: "cards", columnId: input.columnId },
        input.beforeId,
        input.afterId,
        id,
      );
      await tx
        .update(cards)
        .set({
          columnId: input.columnId,
          position,
          version: sql`${cards.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(cards.id, id));
      await touchBoard(tx, before.boardId);
    });
    const card = await loadCard(ctx.db, id);
    await emit(ctx, card.boardId, actor, { type: "card.upserted", card });
    if (input.columnId !== before.columnId) {
      const names = await ctx.db
        .select({ id: columns.id, title: columns.title })
        .from(columns)
        .where(eq(columns.boardId, card.boardId));
      const title = (cid: string) => names.find((n) => n.id === cid)?.title ?? "?";
      await logActivity(
        ctx,
        card.boardId,
        actor,
        "card.moved",
        `moved “${card.title}” from ${title(before.columnId)} to ${title(input.columnId)}`,
      );
    }
    return { card };
  });

  app.delete("/api/cards/:id", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const before = await cardMeta(ctx.db, id);
    await requireRole(ctx.db, before.boardId, actor.userId, "editor");
    await ctx.db.delete(cards).where(eq(cards.id, id));
    await emit(ctx, before.boardId, actor, { type: "card.deleted", cardId: id });
    await logActivity(ctx, before.boardId, actor, "card.deleted", `deleted “${before.title}”`);
    return reply.status(204).send();
  });

  // ---------------------------------------------------------------- comments

  app.get("/api/cards/:id/comments", async (req) => {
    const userId = await ctx.auth.requireUserId(req);
    const { id } = parse(idParam, req.params);
    const meta = await cardMeta(ctx.db, id);
    await requireRole(ctx.db, meta.boardId, userId, "viewer");
    const rows = await ctx.db
      .select({
        id: comments.id,
        cardId: comments.cardId,
        body: comments.body,
        createdAt: comments.createdAt,
        author: userFields,
      })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.cardId, id))
      .orderBy(asc(comments.createdAt));
    return { comments: rows.map((r) => ({ ...r, createdAt: iso(r.createdAt) })) };
  });

  app.post("/api/cards/:id/comments", async (req, reply) => {
    const actor = await actorFrom(ctx, req);
    const { id } = parse(idParam, req.params);
    const input = parse(createCommentInput, req.body);
    const meta = await cardMeta(ctx.db, id);
    await requireRole(ctx.db, meta.boardId, actor.userId, "editor");
    const [row] = await ctx.db
      .insert(comments)
      .values({ cardId: id, authorId: actor.userId, body: input.body })
      .returning();
    const [author] = await ctx.db.select(userFields).from(users).where(eq(users.id, actor.userId));
    const comment: Comment = {
      id: row!.id,
      cardId: id,
      body: row!.body,
      createdAt: iso(row!.createdAt),
      author: author!,
    };
    await emit(ctx, meta.boardId, actor, { type: "comment.created", comment });
    await emit(ctx, meta.boardId, actor, { type: "card.upserted", card: await loadCard(ctx.db, id) });
    await logActivity(ctx, meta.boardId, actor, "comment.created", `commented on “${meta.title}”`);
    return reply.status(201).send({ comment });
  });
}
