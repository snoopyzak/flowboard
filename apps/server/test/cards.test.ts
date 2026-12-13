import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, register, resetDb, startApp, type Session, type TestApp } from "./helpers.js";

let t: TestApp;
let ada: Session;
let board: any;
beforeAll(async () => (t = await startApp()));
afterAll(async () => t.app.close());
beforeEach(async () => {
  await resetDb(t);
  ada = await register(t, "Ada");
  board = (await api(t, ada, "POST", "/api/boards", { title: "B", template: "kanban" })).body.board;
});

const col = (i: number) => board.columns[i].id as string;
async function card(title: string, column = col(0)) {
  const res = await api(t, ada, "POST", `/api/boards/${board.id}/cards`, { columnId: column, title });
  expect(res.status).toBe(201);
  return res.body.card;
}
async function titles(column: string) {
  const b = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board;
  return b.cards.filter((c: any) => c.columnId === column).map((c: any) => c.title);
}

describe("cards", () => {
  it("appends new cards to the bottom of a column", async () => {
    await card("a");
    await card("b");
    await card("c");
    expect(await titles(col(0))).toEqual(["a", "b", "c"]);
  });

  it("moves cards within and across columns", async () => {
    const a = await card("a");
    const b = await card("b");
    const c = await card("c");
    // c to the top
    await api(t, ada, "POST", `/api/cards/${c.id}/move`, { columnId: col(0), beforeId: null, afterId: a.id });
    expect(await titles(col(0))).toEqual(["c", "a", "b"]);
    // a between c and b stays; move b between c and a
    await api(t, ada, "POST", `/api/cards/${b.id}/move`, { columnId: col(0), beforeId: c.id, afterId: a.id });
    expect(await titles(col(0))).toEqual(["c", "b", "a"]);
    // a to another column
    const moved = await api(t, ada, "POST", `/api/cards/${a.id}/move`, {
      columnId: col(1),
      beforeId: null,
      afterId: null,
    });
    expect(moved.body.card.columnId).toBe(col(1));
    expect(moved.body.card.version).toBe(2);
    expect(await titles(col(1))).toEqual(["a"]);
  });

  it("keeps a consistent order after many random moves", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) ids.push((await card(`c${i}`)).id);
    let order = [...ids];
    let seed = 42;
    const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    for (let i = 0; i < 40; i++) {
      const id = order[rand(order.length)]!;
      const rest = order.filter((x) => x !== id);
      const at = rand(rest.length + 1);
      await api(t, ada, "POST", `/api/cards/${id}/move`, {
        columnId: col(0),
        beforeId: rest[at - 1] ?? null,
        afterId: rest[at] ?? null,
      });
      order = [...rest.slice(0, at), id, ...rest.slice(at)];
    }
    const b = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board;
    expect(b.cards.map((c: any) => c.id)).toEqual(order);
  });

  it("tolerates stale neighbours without corrupting the order", async () => {
    const a = await card("a");
    const b = await card("b");
    const c = await card("c");
    const elsewhere = await card("x", col(1));
    // The client thinks `elsewhere` is in this column (it moved meanwhile):
    // the server ignores it and uses the neighbour it can still find.
    const res = await api(t, ada, "POST", `/api/cards/${c.id}/move`, {
      columnId: col(0),
      beforeId: elsewhere.id,
      afterId: b.id,
    });
    expect(res.status).toBe(200);
    expect(await titles(col(0))).toEqual(["a", "c", "b"]);
    expect(a).toBeTruthy();
  });

  it("updates fields and bumps the version", async () => {
    const c = await card("a");
    const res = await api(t, ada, "PATCH", `/api/cards/${c.id}`, {
      title: "Renamed",
      labels: ["bug", "urgent"],
      dueDate: "2027-01-15",
      assigneeId: ada.user.id,
    });
    expect(res.status).toBe(200);
    expect(res.body.card).toMatchObject({
      title: "Renamed",
      labels: ["bug", "urgent"],
      dueDate: "2027-01-15",
      assigneeId: ada.user.id,
      version: 2,
    });
  });

  it("detects conflicting edits with expectedVersion", async () => {
    const c = await card("a");
    const first = await api(t, ada, "PATCH", `/api/cards/${c.id}`, { title: "first", expectedVersion: 1 });
    expect(first.status).toBe(200);
    const second = await api(t, ada, "PATCH", `/api/cards/${c.id}`, { title: "second", expectedVersion: 1 });
    expect(second.status).toBe(409);
    expect(second.body.card.title).toBe("first"); // the client gets the current card to reconcile
  });

  it("only assigns board members", async () => {
    const c = await card("a");
    const grace = await register(t, "Grace");
    const res = await api(t, ada, "PATCH", `/api/cards/${c.id}`, { assigneeId: grace.user.id });
    expect(res.status).toBe(400);
  });

  it("enforces WIP limits on create and move", async () => {
    await api(t, ada, "PATCH", `/api/columns/${col(1)}`, { wipLimit: 1 });
    await card("first", col(1));
    const res = await api(t, ada, "POST", `/api/boards/${board.id}/cards`, {
      columnId: col(1),
      title: "second",
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("limit");
    const x = await card("x");
    const move = await api(t, ada, "POST", `/api/cards/${x.id}/move`, {
      columnId: col(1),
      beforeId: null,
      afterId: null,
    });
    expect(move.status).toBe(409);
  });

  it("does not let cards move to another board's column", async () => {
    const other = (await api(t, ada, "POST", "/api/boards", { title: "Other" })).body.board;
    const c = await card("a");
    const res = await api(t, ada, "POST", `/api/cards/${c.id}/move`, {
      columnId: other.columns[0].id,
      beforeId: null,
      afterId: null,
    });
    expect(res.status).toBe(404);
  });

  it("adds comments and counts them", async () => {
    const c = await card("a");
    const res = await api(t, ada, "POST", `/api/cards/${c.id}/comments`, { body: "Looks good" });
    expect(res.status).toBe(201);
    const list = await api(t, ada, "GET", `/api/cards/${c.id}/comments`);
    expect(list.body.comments).toHaveLength(1);
    expect(list.body.comments[0].author.name).toBe("Ada");
    const b = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board;
    expect(b.cards[0].commentCount).toBe(1);
    const boards = (await api(t, ada, "GET", "/api/boards")).body.boards;
    expect(boards[0].cardCount).toBe(1);
  });

  it("deletes cards and columns", async () => {
    const c = await card("a");
    expect((await api(t, ada, "DELETE", `/api/cards/${c.id}`)).status).toBe(204);
    await card("b");
    expect((await api(t, ada, "DELETE", `/api/columns/${col(0)}`)).status).toBe(204);
    const b = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board;
    expect(b.cards).toHaveLength(0);
    expect(b.columns).toHaveLength(3);
  });
});
