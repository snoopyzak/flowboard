import { describe, expect, it } from "vitest";
import type { Board, Card } from "@flowboard/shared";
import { boardReducer, cardsIn, initialState, sortedColumns, type BoardState } from "./state";

const card = (id: string, position: string, version = 1, columnId = "c1"): Card => ({
  id,
  boardId: "b",
  columnId,
  title: id,
  description: "",
  position,
  labels: [],
  assigneeId: null,
  dueDate: null,
  version,
  commentCount: 0,
  cover: null,
  reactions: [],
  createdBy: "u",
  createdAt: "",
  updatedAt: "",
});

const board: Board = {
  id: "b",
  title: "Board",
  description: "",
  theme: "aurora",
  emoji: "📋",
  role: "owner",
  members: [],
  columns: [
    { id: "c2", boardId: "b", title: "Done", position: "a1", wipLimit: null },
    { id: "c1", boardId: "b", title: "Todo", position: "a0", wipLimit: null },
  ],
  cards: [card("x", "a1"), card("y", "a0"), card("z", "a0", 1, "c2")],
};

const loaded = (): BoardState => boardReducer(initialState, { type: "loaded", board });

describe("board state", () => {
  it("sorts columns and cards by fractional position", () => {
    const s = loaded();
    expect(sortedColumns(s.board!).map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(cardsIn(s.board!, "c1").map((c) => c.id)).toEqual(["y", "x"]);
  });

  it("applies newer card versions and ignores stale or duplicate ones", () => {
    let s = loaded();
    s = boardReducer(s, {
      type: "event",
      event: { type: "card.upserted", card: { ...card("x", "a1", 2), title: "new" } },
    });
    expect(s.board!.cards.find((c) => c.id === "x")!.title).toBe("new");
    // A late event carrying the old version must not roll it back.
    s = boardReducer(s, {
      type: "event",
      event: { type: "card.upserted", card: { ...card("x", "a1", 1), title: "old" } },
    });
    expect(s.board!.cards.find((c) => c.id === "x")!.title).toBe("new");
    // Our own echo (same version) is a no-op.
    const before = s.board;
    s = boardReducer(s, {
      type: "event",
      event: { type: "card.upserted", card: { ...card("x", "a1", 2), title: "new" } },
    });
    expect(s.board).toBe(before);
  });

  it("keeps an optimistic move until the server confirms it", () => {
    let s = loaded();
    s = boardReducer(s, { type: "cardMovedLocally", cardId: "x", columnId: "c2", position: "Zz" });
    expect(cardsIn(s.board!, "c2").map((c) => c.id)).toEqual(["x", "z"]);
    s = boardReducer(s, { type: "cardSaved", card: card("x", "Zy", 2, "c2") });
    expect(s.board!.cards.find((c) => c.id === "x")!.position).toBe("Zy");
  });

  it("drops cards with their column and counts comments", () => {
    let s = loaded();
    s = boardReducer(s, {
      type: "event",
      event: {
        type: "comment.created",
        comment: {
          id: "m",
          cardId: "y",
          body: "hi",
          createdAt: "",
          author: { id: "u", email: "", name: "", color: "", guest: false },
        },
      },
    });
    expect(s.board!.cards.find((c) => c.id === "y")!.commentCount).toBe(1);
    s = boardReducer(s, { type: "event", event: { type: "column.deleted", columnId: "c1" } });
    expect(s.board!.cards.map((c) => c.id)).toEqual(["z"]);
  });

  it("ignores cards for columns it doesn't know", () => {
    const s = boardReducer(loaded(), {
      type: "event",
      event: { type: "card.upserted", card: card("q", "a0", 1, "nope") },
    });
    expect(s.board!.cards).toHaveLength(3);
  });

  it("applies theme changes", () => {
    const s = boardReducer(loaded(), {
      type: "event",
      event: {
        type: "board.updated",
        board: { id: "b", title: "Trip", description: "", theme: "sunset", emoji: "🌴" },
      },
    });
    expect(s.board).toMatchObject({ title: "Trip", theme: "sunset", emoji: "🌴" });
  });

  it("ignores ephemeral events", () => {
    const before = loaded();
    const s = boardReducer(before, {
      type: "event",
      event: { type: "cursor", user: { id: "u", name: "Ada", color: "#000" }, x: 1, y: 2 },
    });
    expect(s.board).toBe(before.board);
  });

  it("tracks presence", () => {
    const users = [{ id: "u", email: "", name: "Ada", color: "#000", guest: false, editingCardId: "x" }];
    const s = boardReducer(loaded(), { type: "event", event: { type: "presence", users } });
    expect(s.presence).toEqual(users);
  });
});
