// Creates demo accounts and a realistic board so the app can be explored
// right away. Safe to run more than once: it does nothing if the demo user
// already exists.
import { eq } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { loadConfig } from "./config.js";
import { createDb, createPool, migrate } from "./db/index.js";
import { activity, boardMembers, boards, cards, columns, users } from "./db/schema.js";
import { Auth, colorFor } from "./auth.js";

export const DEMO_PASSWORD = "demo1234";
const PEOPLE = [
  { email: "ada@demo.dev", name: "Ada Lovelace" },
  { email: "grace@demo.dev", name: "Grace Hopper" },
  { email: "linus@demo.dev", name: "Linus Torvalds" },
];

type CardSeed = [
  title: string,
  labels: string[],
  assignee: number | null,
  dueInDays: number | null,
  description?: string,
];

const BOARD: Record<string, CardSeed[]> = {
  Backlog: [
    ["Dark mode", ["feature", "design"], null, null],
    ["Export board as CSV", ["feature"], null, null],
    ["Investigate slow board load on 500+ cards", ["research"], 2, null],
  ],
  "To do": [
    ["Email notifications for mentions", ["feature"], 1, 9],
    ["Keyboard shortcuts for moving cards", ["feature"], null, 12],
    ["Update onboarding copy", ["chore"], 0, 5],
  ],
  "In progress": [
    [
      "Drag and drop between boards",
      ["feature"],
      0,
      3,
      "Cards should keep their comments and history when moved.\n\nOpen question: what happens to the assignee if they are not a member of the target board?",
    ],
    ["Fix flicker when two people move the same card", ["bug", "urgent"], 2, 1],
  ],
  Review: [["Rate limit login endpoint", ["feature"], 1, 2]],
  Done: [
    ["Real-time presence avatars", ["feature", "design"], 0, null],
    ["Fractional indexing for card order", ["research"], 2, null],
    ["Set up CI", ["chore"], 1, null],
  ],
};

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function main() {
  const cfg = loadConfig();
  const pool = createPool(cfg.databaseUrl, 2);
  await migrate(pool);
  const db = createDb(pool);
  const auth = new Auth({ jwtSecret: cfg.jwtSecret, cookieSecure: false });

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, PEOPLE[0]!.email));
  if (existing) {
    console.log("demo data already present");
    await pool.end();
    return;
  }

  const hash = await auth.hashPassword(DEMO_PASSWORD);
  await db.transaction(async (tx) => {
    const people = await tx
      .insert(users)
      .values(PEOPLE.map((p) => ({ ...p, color: colorFor(p.email), passwordHash: hash })))
      .returning({ id: users.id });
    const ids = people.map((p) => p.id);
    const [board] = await tx
      .insert(boards)
      .values({
        title: "Flowboard roadmap",
        description: "What we're building next. Open this board in two windows to see live updates.",
        ownerId: ids[0]!,
      })
      .returning({ id: boards.id });
    const boardId = board!.id;
    await tx.insert(boardMembers).values([
      { boardId, userId: ids[0]!, role: "owner" },
      { boardId, userId: ids[1]!, role: "editor" },
      { boardId, userId: ids[2]!, role: "viewer" },
    ]);

    const titles = Object.keys(BOARD);
    const colKeys = generateNKeysBetween(null, null, titles.length);
    const cols = await tx
      .insert(columns)
      .values(
        titles.map((title, i) => ({
          boardId,
          title,
          position: colKeys[i]!,
          wipLimit: title === "In progress" ? 3 : null,
        })),
      )
      .returning({ id: columns.id, title: columns.title });
    for (const col of cols) {
      const seeds = BOARD[col.title]!;
      const keys = generateNKeysBetween(null, null, seeds.length);
      await tx.insert(cards).values(
        seeds.map(([title, labels, assignee, due, description], i) => ({
          boardId,
          columnId: col.id,
          title,
          labels,
          description: description ?? "",
          position: keys[i]!,
          assigneeId: assignee === null ? null : ids[assignee]!,
          dueDate: due === null ? null : day(due),
          createdBy: ids[0]!,
        })),
      );
    }
    await tx.insert(activity).values([
      { boardId, actorId: ids[0]!, type: "board.created", summary: "created the board" },
      { boardId, actorId: ids[0]!, type: "member.added", summary: "added Grace Hopper as editor" },
      { boardId, actorId: ids[0]!, type: "member.added", summary: "added Linus Torvalds as viewer" },
    ]);

    // A second, personal board for Ada.
    const [personal] = await tx
      .insert(boards)
      .values({ title: "Personal", description: "Things to remember", ownerId: ids[0]! })
      .returning({ id: boards.id });
    await tx.insert(boardMembers).values({ boardId: personal!.id, userId: ids[0]!, role: "owner" });
    const pk = generateNKeysBetween(null, null, 3);
    await tx
      .insert(columns)
      .values(
        ["Ideas", "Doing", "Done"].map((title, i) => ({ boardId: personal!.id, title, position: pk[i]! })),
      );
  });

  console.log(`seeded demo data. Sign in as ${PEOPLE.map((p) => p.email).join(", ")} / ${DEMO_PASSWORD}`);
  await pool.end();
}

await main();
