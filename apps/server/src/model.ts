// Data access shared by the routes: permissions, serialization, ordering,
// activity log and event publishing.
import { and, asc, desc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { generateKeyBetween } from "fractional-indexing";
import type {
  Activity,
  BoardEvent,
  Card,
  Column,
  Cover,
  Member,
  Reaction,
  Role,
  User,
} from "@flowboard/shared";
import type { DbOrTx, Db } from "./db/index.js";
import { activity, boardMembers, cards, columns, users } from "./db/schema.js";
import type { EventBus } from "./realtime/bus.js";
import type { Auth } from "./auth.js";
import type { Hub } from "./realtime/hub.js";
import { forbidden, notFound } from "./http.js";

export interface Ctx {
  db: Db;
  auth: Auth;
  bus: EventBus;
  hub: Hub;
}

// ---------------------------------------------------------------- permissions

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export async function getRole(db: DbOrTx, boardId: string, userId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: boardMembers.role })
    .from(boardMembers)
    .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, userId)));
  return row?.role ?? null;
}

/**
 * Throws 404 if the user is not a member (so board ids can't be probed) and
 * 403 if their role is below `min`.
 */
export async function requireRole(db: DbOrTx, boardId: string, userId: string, min: Role): Promise<Role> {
  const role = await getRole(db, boardId, userId);
  if (!role) throw notFound("Board not found");
  if (RANK[role] < RANK[min]) {
    throw forbidden(min === "owner" ? "Only the board owner can do this" : "Viewers can't edit this board");
  }
  return role;
}

// -------------------------------------------------------------- serialization

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

export const userFields = {
  id: users.id,
  email: users.email,
  name: users.name,
  color: users.color,
  guest: users.guest,
};

export async function loadUser(db: DbOrTx, id: string): Promise<User> {
  const [u] = await db.select(userFields).from(users).where(eq(users.id, id));
  if (!u) throw notFound("User not found");
  return u;
}

export async function loadMembers(db: DbOrTx, boardId: string): Promise<Member[]> {
  return db
    .select({ ...userFields, role: boardMembers.role })
    .from(boardMembers)
    .innerJoin(users, eq(users.id, boardMembers.userId))
    .where(eq(boardMembers.boardId, boardId))
    .orderBy(asc(boardMembers.createdAt));
}

const cardFields = {
  id: cards.id,
  boardId: cards.boardId,
  columnId: cards.columnId,
  title: cards.title,
  description: cards.description,
  position: cards.position,
  labels: cards.labels,
  assigneeId: cards.assigneeId,
  dueDate: cards.dueDate,
  version: cards.version,
  createdBy: cards.createdBy,
  createdAt: cards.createdAt,
  updatedAt: cards.updatedAt,
  // Written out with table names: drizzle leaves column references in
  // select-list subqueries unqualified, which would bind to the inner table.
  commentCount: sql<number>`(select count(*)::int from comments c where c.card_id = "cards"."id")`.mapWith(
    Number,
  ),
  cover: cards.cover,
  // Grouped per emoji, in the order each emoji was first used.
  reactions: sql<Reaction[]>`(
    select coalesce(json_agg(json_build_object('emoji', t.emoji, 'userIds', t.ids) order by t.first), '[]'::json)
    from (
      select r.emoji, array_agg(r.user_id order by r.created_at) as ids, min(r.created_at) as first
      from card_reactions r where r.card_id = "cards"."id" group by r.emoji
    ) t)`,
};

type CardRow = { createdAt: Date; updatedAt: Date; cover: string | null } & Omit<
  Card,
  "createdAt" | "updatedAt" | "cover"
>;
const toCard = (r: CardRow): Card => ({
  ...r,
  cover: r.cover as Cover | null,
  createdAt: iso(r.createdAt),
  updatedAt: iso(r.updatedAt),
});

export async function loadCards(db: DbOrTx, boardId: string): Promise<Card[]> {
  const rows = await db
    .select(cardFields)
    .from(cards)
    .where(eq(cards.boardId, boardId))
    .orderBy(asc(cards.position), asc(cards.id));
  return rows.map(toCard);
}

export async function loadCard(db: DbOrTx, id: string): Promise<Card> {
  const [row] = await db.select(cardFields).from(cards).where(eq(cards.id, id));
  if (!row) throw notFound("Card not found");
  return toCard(row);
}

const columnFields = {
  id: columns.id,
  boardId: columns.boardId,
  title: columns.title,
  position: columns.position,
  wipLimit: columns.wipLimit,
};

export async function loadColumns(db: DbOrTx, boardId: string): Promise<Column[]> {
  return db
    .select(columnFields)
    .from(columns)
    .where(eq(columns.boardId, boardId))
    .orderBy(asc(columns.position), asc(columns.id));
}

export async function loadColumn(db: DbOrTx, id: string): Promise<Column> {
  const [row] = await db.select(columnFields).from(columns).where(eq(columns.id, id));
  if (!row) throw notFound("Column not found");
  return row;
}

// ------------------------------------------------------------------- ordering
//
// Items are ordered by fractional-index keys. To insert an item between two
// neighbours we generate a key that sorts between theirs, so a move updates
// exactly one row. Callers hold a row lock on the parent (column or board),
// so concurrent inserts into the same list are serialized and can never
// produce two identical keys.

type Scope = { kind: "cards"; columnId: string } | { kind: "columns"; boardId: string };

function scopeTable(scope: Scope) {
  return scope.kind === "cards"
    ? { table: cards, pos: cards.position, id: cards.id, where: eq(cards.columnId, scope.columnId) }
    : { table: columns, pos: columns.position, id: columns.id, where: eq(columns.boardId, scope.boardId) };
}

async function positionOf(tx: DbOrTx, scope: Scope, id: string): Promise<string | null> {
  const s = scopeTable(scope);
  const [row] = await tx
    .select({ pos: s.pos })
    .from(s.table)
    .where(and(s.where, eq(s.id, id)));
  return row?.pos ?? null;
}

/**
 * Computes the key for an item placed right after `beforeId` (or right before
 * `afterId` if beforeId is null; or at the end if both are null), ignoring the
 * item being moved. Neighbours are re-read from the database, so stale client
 * state can only make the item land in a slightly different place, never
 * corrupt the order.
 */
export async function positionFor(
  tx: DbOrTx,
  scope: Scope,
  beforeId: string | null,
  afterId: string | null,
  movingId: string | null = null,
): Promise<string> {
  const s = scopeTable(scope);
  const others = movingId ? and(s.where, ne(s.id, movingId)) : s.where;
  const next = async (pos: string) =>
    (
      await tx
        .select({ pos: s.pos })
        .from(s.table)
        .where(and(others, gt(s.pos, pos)))
        .orderBy(asc(s.pos))
        .limit(1)
    )[0]?.pos ?? null;
  const prev = async (pos: string) =>
    (
      await tx
        .select({ pos: s.pos })
        .from(s.table)
        .where(and(others, lt(s.pos, pos)))
        .orderBy(desc(s.pos))
        .limit(1)
    )[0]?.pos ?? null;

  const lo = beforeId && beforeId !== movingId ? await positionOf(tx, scope, beforeId) : null;
  if (lo) return generateKeyBetween(lo, await next(lo));
  const hi = afterId && afterId !== movingId ? await positionOf(tx, scope, afterId) : null;
  if (hi) return generateKeyBetween(await prev(hi), hi);
  if (afterId === null && beforeId === null) {
    // No neighbours given: append at the end.
    const [last] = await tx.select({ pos: s.pos }).from(s.table).where(others).orderBy(desc(s.pos)).limit(1);
    return generateKeyBetween(last?.pos ?? null, null);
  }
  // Neighbours vanished meanwhile: fall back to the end of the list.
  return positionFor(tx, scope, null, null, movingId);
}

export async function lockColumn(tx: DbOrTx, columnId: string) {
  const [row] = await tx
    .select({ id: columns.id, boardId: columns.boardId })
    .from(columns)
    .where(eq(columns.id, columnId))
    .for("update");
  if (!row) throw notFound("Column not found");
  return row;
}

// ------------------------------------------------------------ events & activity

export interface Actor {
  userId: string;
  clientId: string | null;
}

export async function emit(ctx: Ctx, boardId: string, actor: Actor | null, event: BoardEvent) {
  await ctx.bus.publish({
    kind: "event",
    envelope: { boardId, actorId: actor?.userId ?? null, clientId: actor?.clientId ?? null, event },
  });
}

/** Appends to the board's activity log and pushes it to connected clients. */
export async function logActivity(ctx: Ctx, boardId: string, actor: Actor, type: string, summary: string) {
  const [row] = await ctx.db
    .insert(activity)
    .values({ boardId, actorId: actor.userId, type, summary })
    .returning();
  if (!row) return;
  const entry: Activity = {
    id: row.id,
    boardId,
    actor: await loadUser(ctx.db, actor.userId),
    type,
    summary,
    createdAt: iso(row.createdAt),
  };
  await emit(ctx, boardId, actor, { type: "activity", activity: entry });
}

export async function loadActivity(db: DbOrTx, boardId: string, limit = 50): Promise<Activity[]> {
  const rows = await db
    .select({
      id: activity.id,
      boardId: activity.boardId,
      type: activity.type,
      summary: activity.summary,
      createdAt: activity.createdAt,
      actor: userFields,
    })
    .from(activity)
    .innerJoin(users, eq(users.id, activity.actorId))
    .where(eq(activity.boardId, boardId))
    .orderBy(desc(activity.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt) }));
}

export { iso };
