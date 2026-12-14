// Drizzle table definitions. They mirror migrations/*.sql, which are the
// source of truth for the database schema.
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  date,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  passwordHash: text("password_hash").notNull(),
  guest: boolean("guest").notNull().default(false),
  createdAt: createdAt(),
});

export const boards = pgTable("boards", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  theme: text("theme").notNull().default("aurora"),
  emoji: text("emoji").notNull().default("📋"),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const boardMembers = pgTable(
  "board_members",
  {
    boardId: uuid("board_id")
      .notNull()
      .references(() => boards.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: ["owner", "editor", "viewer"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.userId] })],
);

export const columns = pgTable("columns", {
  id: uuid("id").primaryKey().defaultRandom(),
  boardId: uuid("board_id")
    .notNull()
    .references(() => boards.id),
  title: text("title").notNull(),
  position: text("position").notNull(),
  wipLimit: integer("wip_limit"),
  createdAt: createdAt(),
});

export const cards = pgTable("cards", {
  id: uuid("id").primaryKey().defaultRandom(),
  boardId: uuid("board_id")
    .notNull()
    .references(() => boards.id),
  columnId: uuid("column_id")
    .notNull()
    .references(() => columns.id),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  position: text("position").notNull(),
  labels: text("labels")
    .array()
    .notNull()
    .default(sql`'{}'`),
  assigneeId: uuid("assignee_id").references(() => users.id),
  dueDate: date("due_date", { mode: "string" }),
  cover: text("cover"),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const comments = pgTable("comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  cardId: uuid("card_id")
    .notNull()
    .references(() => cards.id),
  authorId: uuid("author_id")
    .notNull()
    .references(() => users.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const activity = pgTable("activity", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  boardId: uuid("board_id")
    .notNull()
    .references(() => boards.id),
  actorId: uuid("actor_id")
    .notNull()
    .references(() => users.id),
  type: text("type").notNull(),
  summary: text("summary").notNull(),
  createdAt: createdAt(),
});

export const cardReactions = pgTable(
  "card_reactions",
  {
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    emoji: text("emoji").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.cardId, t.userId, t.emoji] })],
);

export const boardInvites = pgTable("board_invites", {
  token: text("token").primaryKey(),
  boardId: uuid("board_id")
    .notNull()
    .references(() => boards.id),
  role: text("role", { enum: ["editor", "viewer"] }).notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
});
