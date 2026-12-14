// Creates demo accounts and a few lively boards so the app can be explored
// right away. Safe to run more than once: it does nothing if the demo users
// already exist.
import { eq } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import type { Cover, Label, Theme } from "@flowboard/shared";
import { loadConfig } from "./config.js";
import { createDb, createPool, migrate, type Tx } from "./db/index.js";
import { activity, boardMembers, boards, cardReactions, cards, columns, users } from "./db/schema.js";
import { Auth, colorFor } from "./auth.js";

export const DEMO_PASSWORD = "demo1234";
const PEOPLE = [
  { email: "ada@demo.dev", name: "Ada Lovelace" },
  { email: "grace@demo.dev", name: "Grace Hopper" },
  { email: "linus@demo.dev", name: "Linus Torvalds" },
];
const ADA = 0;
const GRACE = 1;
const LINUS = 2;

interface CardSeed {
  title: string;
  labels?: Label[];
  cover?: Cover;
  assignee?: number;
  due?: number; // days from today
  description?: string;
  reactions?: Record<string, number[]>;
}

interface BoardSeed {
  title: string;
  description: string;
  emoji: string;
  theme: Theme;
  owner: number;
  members: Array<[number, "editor" | "viewer"]>;
  lists: Array<[string, CardSeed[], number?]>; // [title, cards, wip limit]
}

const BOARDS: BoardSeed[] = [
  {
    title: "Summer road trip",
    description: "Lisbon → Porto → the coast. Open in two windows to see live updates!",
    emoji: "🚐",
    theme: "sunset",
    owner: ADA,
    members: [
      [GRACE, "editor"],
      [LINUS, "viewer"],
    ],
    lists: [
      [
        "Ideas",
        [
          { title: "Surf lesson in Ericeira 🏄", labels: ["research"], reactions: { "🔥": [GRACE, LINUS] } },
          { title: "Day trip to Sintra palaces", cover: "violet", reactions: { "👀": [LINUS] } },
          { title: "Find a good pastel de nata spot", reactions: { "❤️": [ADA, GRACE, LINUS] } },
        ],
      ],
      [
        "Booking",
        [
          {
            title: "Rent the camper van",
            cover: "orange",
            labels: ["urgent"],
            assignee: ADA,
            due: 2,
            description: "Pick-up in Lisbon, drop-off in Porto. Check if one-way fees apply.",
            reactions: { "🚀": [GRACE] },
          },
          { title: "Book Porto Airbnb (3 nights)", assignee: GRACE, due: 5 },
        ],
        3,
      ],
      [
        "Packing",
        [
          { title: "Sunscreen, hats, the good speaker 🔊", assignee: GRACE },
          { title: "Road trip playlist", cover: "pink", reactions: { "🎉": [ADA, GRACE] } },
        ],
      ],
      [
        "Done ✅",
        [
          { title: "Pick the dates", cover: "green", reactions: { "👍": [ADA, GRACE, LINUS] } },
          { title: "Ask for time off", assignee: ADA },
        ],
      ],
    ],
  },
  {
    title: "Flowboard roadmap",
    description: "What we're building next.",
    emoji: "🚀",
    theme: "aurora",
    owner: ADA,
    members: [[GRACE, "editor"]],
    lists: [
      [
        "Backlog",
        [
          { title: "Export board as CSV", labels: ["feature"] },
          { title: "Investigate slow load on 500+ cards", labels: ["research"], assignee: GRACE },
        ],
      ],
      [
        "In progress",
        [
          {
            title: "Email notifications for mentions",
            labels: ["feature"],
            cover: "blue",
            assignee: GRACE,
            due: 6,
          },
          {
            title: "Fix flicker when two people move the same card",
            labels: ["bug", "urgent"],
            assignee: ADA,
            due: 1,
            reactions: { "👀": [GRACE] },
          },
        ],
        3,
      ],
      [
        "Done",
        [
          {
            title: "Live cursors",
            labels: ["feature", "design"],
            cover: "teal",
            reactions: { "🔥": [ADA, GRACE] },
          },
          { title: "Invite links and guest accounts", labels: ["feature"], reactions: { "🎉": [GRACE] } },
          { title: "Dark mode", labels: ["design"], reactions: { "💯": [ADA] } },
        ],
      ],
    ],
  },
  {
    title: "Moving apartments",
    description: "New place on the 12th!",
    emoji: "🏠",
    theme: "ocean",
    owner: ADA,
    members: [[GRACE, "editor"]],
    lists: [
      [
        "To do",
        [
          { title: "Order boxes", due: 3 },
          { title: "Change address at the bank", labels: ["chore"] },
        ],
      ],
      ["Doing", [{ title: "Sell the old couch", cover: "yellow", assignee: ADA }]],
      ["Done", [{ title: "Sign the lease", cover: "green", reactions: { "🎉": [ADA, GRACE] } }]],
    ],
  },
  {
    title: "Game night",
    description: "Friday, 8pm at Grace's",
    emoji: "🎮",
    theme: "candy",
    owner: GRACE,
    members: [
      [ADA, "editor"],
      [LINUS, "editor"],
    ],
    lists: [
      [
        "Games",
        [
          { title: "Something co-op for 4 players", cover: "violet", reactions: { "👍": [ADA, LINUS] } },
          { title: "A quick party game to start", reactions: { "😂": [LINUS] } },
        ],
      ],
      [
        "Snacks",
        [
          { title: "Pizza 🍕", assignee: LINUS },
          { title: "Something healthy (lol)", reactions: { "😂": [ADA, GRACE] } },
        ],
      ],
      ["Done", []],
    ],
  },
];

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function seedBoard(tx: Tx, ids: string[], b: BoardSeed) {
  const [board] = await tx
    .insert(boards)
    .values({
      title: b.title,
      description: b.description,
      emoji: b.emoji,
      theme: b.theme,
      ownerId: ids[b.owner]!,
    })
    .returning({ id: boards.id });
  const boardId = board!.id;
  await tx
    .insert(boardMembers)
    .values([
      { boardId, userId: ids[b.owner]!, role: "owner" as const },
      ...b.members.map(([who, role]) => ({ boardId, userId: ids[who]!, role })),
    ]);
  const colKeys = generateNKeysBetween(null, null, b.lists.length);
  for (const [i, [title, seeds, wipLimit]] of b.lists.entries()) {
    const [col] = await tx
      .insert(columns)
      .values({ boardId, title, position: colKeys[i]!, wipLimit: wipLimit ?? null })
      .returning({ id: columns.id });
    const keys = generateNKeysBetween(null, null, seeds.length);
    for (const [j, c] of seeds.entries()) {
      const [card] = await tx
        .insert(cards)
        .values({
          boardId,
          columnId: col!.id,
          title: c.title,
          labels: c.labels ?? [],
          cover: c.cover ?? null,
          description: c.description ?? "",
          position: keys[j]!,
          assigneeId: c.assignee === undefined ? null : ids[c.assignee]!,
          dueDate: c.due === undefined ? null : day(c.due),
          createdBy: ids[b.owner]!,
        })
        .returning({ id: cards.id });
      const reactions = Object.entries(c.reactions ?? {}).flatMap(([emoji, who]) =>
        who.map((w) => ({ cardId: card!.id, userId: ids[w]!, emoji })),
      );
      if (reactions.length) await tx.insert(cardReactions).values(reactions);
    }
  }
  await tx.insert(activity).values([
    { boardId, actorId: ids[b.owner]!, type: "board.created", summary: "created the board" },
    ...b.members.map(([who, role]) => ({
      boardId,
      actorId: ids[b.owner]!,
      type: "member.added",
      summary: `added ${PEOPLE[who]!.name} as ${role}`,
    })),
  ]);
}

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
    for (const b of BOARDS) await seedBoard(tx, ids, b);
  });

  console.log(`seeded demo data. Sign in as ${PEOPLE.map((p) => p.email).join(", ")} / ${DEMO_PASSWORD}`);
  await pool.end();
}

await main();
