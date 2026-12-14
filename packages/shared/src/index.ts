// Types and validation schemas shared by the server and the web app, so the
// API contract and the real-time event protocol are checked at compile time
// on both sides.
import { z } from "zod";
import { COVERS, LABELS, REACTIONS, THEMES, type Theme, type Cover } from "./constants.js";

export * from "./constants.js";

// ------------------------------------------------------------------ entities

export type Role = "owner" | "editor" | "viewer";

export interface User {
  id: string;
  email: string;
  name: string;
  color: string;
  guest: boolean; // joined through an invite link with just a name
}

export interface BoardSummary {
  id: string;
  title: string;
  description: string;
  theme: Theme;
  emoji: string;
  role: Role;
  cardCount: number;
  members: User[];
  updatedAt: string;
}

export interface Member extends User {
  role: Role;
}

export interface Column {
  id: string;
  boardId: string;
  title: string;
  position: string; // fractional index: sorts lexicographically
  wipLimit: number | null;
}

export interface Card {
  id: string;
  boardId: string;
  columnId: string;
  title: string;
  description: string;
  position: string;
  labels: string[];
  assigneeId: string | null;
  dueDate: string | null; // YYYY-MM-DD
  version: number; // incremented on every change; newer versions win on the client
  commentCount: number;
  cover: Cover | null;
  reactions: Reaction[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  cardId: string;
  author: User;
  body: string;
  createdAt: string;
}

export interface Activity {
  id: number;
  boardId: string;
  actor: User;
  type: string;
  summary: string;
  createdAt: string;
}

export interface Reaction {
  emoji: string;
  userIds: string[];
}

export interface Invite {
  token: string;
  role: "editor" | "viewer";
  createdAt: string;
}

export interface InvitePreview {
  board: { id: string; title: string; emoji: string; theme: Theme };
  role: "editor" | "viewer";
  invitedBy: string;
  memberCount: number;
}

export interface Board {
  id: string;
  title: string;
  description: string;
  theme: Theme;
  emoji: string;
  role: Role;
  members: Member[];
  columns: Column[];
  cards: Card[];
}

const emoji = z.string().min(1).max(16);

// ------------------------------------------------------------------ inputs

const title = z.string().trim().min(1, "Title is required").max(200);

export const registerInput = z.object({
  email: z
    .email()
    .max(254)
    .transform((e) => e.toLowerCase()),
  name: z.string().trim().min(1).max(60),
  password: z.string().min(8, "Use at least 8 characters").max(200),
});

export const loginInput = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(200),
});

export const createBoardInput = z.object({
  title,
  description: z.string().max(1000).default(""),
  template: z.enum(["empty", "kanban", "sprint"]).default("kanban"),
  theme: z.enum(THEMES).default("aurora"),
  emoji: emoji.default("📋"),
});

export const updateBoardInput = z.object({
  title: title.optional(),
  description: z.string().max(1000).optional(),
  theme: z.enum(THEMES).optional(),
  emoji: emoji.optional(),
});

export const createColumnInput = z.object({
  title: title.max(60),
  afterId: z.uuid().nullable().optional(), // insert after this column; omitted = at the end
});

export const updateColumnInput = z.object({
  title: title.max(60).optional(),
  wipLimit: z.number().int().min(1).max(999).nullable().optional(),
});

export const moveColumnInput = z.object({
  beforeId: z.uuid().nullable(), // neighbours after the move (null = edge)
  afterId: z.uuid().nullable(),
});

export const createCardInput = z.object({
  columnId: z.uuid(),
  title,
  description: z.string().max(4000).default(""),
  labels: z.array(z.enum(LABELS)).max(6).default([]),
});

export const updateCardInput = z.object({
  title: title.optional(),
  description: z.string().max(4000).optional(),
  labels: z.array(z.enum(LABELS)).max(6).optional(),
  assigneeId: z.uuid().nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  cover: z.enum(COVERS).nullable().optional(),
  // Optimistic concurrency: if given, the update fails with 409 when the card changed meanwhile.
  expectedVersion: z.number().int().optional(),
});

export const moveCardInput = z.object({
  columnId: z.uuid(),
  beforeId: z.uuid().nullable(), // card that will be above it (null = top)
  afterId: z.uuid().nullable(), // card that will be below it (null = bottom)
});

export const createCommentInput = z.object({
  body: z.string().trim().min(1).max(2000),
});

export const reactionInput = z.object({ emoji: z.enum(REACTIONS) });

export const guestInput = z.object({ name: z.string().trim().min(1).max(40) });

export const createInviteInput = z.object({ role: z.enum(["editor", "viewer"]).default("editor") });

export const addMemberInput = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  role: z.enum(["editor", "viewer"]).default("editor"),
});

export const updateMemberInput = z.object({
  role: z.enum(["editor", "viewer"]),
});

export type RegisterInput = z.input<typeof registerInput>;
export type CreateCardInput = z.input<typeof createCardInput>;
export type UpdateCardInput = z.input<typeof updateCardInput>;
export type MoveCardInput = z.input<typeof moveCardInput>;

// -------------------------------------------------------- real-time protocol

export type CursorUser = Pick<User, "id" | "name" | "color">;

export interface PresenceUser extends User {
  editingCardId: string | null;
}

/** Events the server pushes to every client viewing a board. */
export type BoardEvent =
  | {
      type: "board.updated";
      board: { id: string; title: string; description: string; theme: Theme; emoji: string };
    }
  | { type: "board.deleted"; boardId: string }
  | { type: "column.upserted"; column: Column }
  | { type: "column.deleted"; columnId: string }
  | { type: "card.upserted"; card: Card }
  | { type: "card.deleted"; cardId: string }
  | { type: "comment.created"; comment: Comment }
  | { type: "member.upserted"; member: Member }
  | { type: "member.removed"; userId: string }
  | { type: "activity"; activity: Activity }
  | { type: "presence"; users: PresenceUser[] }
  // Ephemeral: relayed to everyone else on the board, never stored.
  | { type: "cursor"; user: CursorUser; x: number | null; y: number | null }
  | { type: "burst"; user: CursorUser; emoji: string }
  | { type: "resync" }; // state may be stale: refetch the board

export interface ServerEnvelope {
  boardId: string;
  actorId: string | null;
  clientId: string | null; // the tab that caused it (so it can skip its own echo)
  event: BoardEvent;
}

/** Messages a client sends over the socket. */
export type ClientMessage =
  | { type: "editing"; cardId: string | null }
  | { type: "ping" }
  // Position in board coordinates (null = pointer left the board).
  | { type: "cursor"; x: number | null; y: number | null }
  | { type: "burst"; emoji: string };
