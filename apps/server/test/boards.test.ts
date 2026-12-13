import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, register, resetDb, startApp, type Session, type TestApp } from "./helpers.js";

let t: TestApp;
let ada: Session;
let grace: Session;
beforeAll(async () => (t = await startApp()));
afterAll(async () => t.app.close());
beforeEach(async () => {
  await resetDb(t);
  ada = await register(t, "Ada");
  grace = await register(t, "Grace");
});

async function newBoard(s = ada, template = "kanban") {
  const res = await api(t, s, "POST", "/api/boards", { title: "Roadmap", template });
  expect(res.status).toBe(201);
  return res.body.board;
}

describe("boards", () => {
  it("creates a board from a template", async () => {
    const board = await newBoard();
    expect(board.role).toBe("owner");
    expect(board.columns.map((c: any) => c.title)).toEqual(["To do", "In progress", "Review", "Done"]);
    const list = await api(t, ada, "GET", "/api/boards");
    expect(list.body.boards).toHaveLength(1);
    expect(list.body.boards[0].members[0].name).toBe("Ada");
  });

  it("hides boards from non-members with 404", async () => {
    const board = await newBoard();
    expect((await api(t, grace, "GET", `/api/boards/${board.id}`)).status).toBe(404);
    expect((await api(t, grace, "GET", "/api/boards")).body.boards).toHaveLength(0);
    expect((await api(t, grace, "PATCH", `/api/boards/${board.id}`, { title: "x" })).status).toBe(404);
  });

  it("enforces roles: viewers read, editors edit, owners manage", async () => {
    const board = await newBoard();
    const add = await api(t, ada, "POST", `/api/boards/${board.id}/members`, {
      email: "grace@test.dev",
      role: "viewer",
    });
    expect(add.status).toBe(201);

    const col = board.columns[0].id;
    expect((await api(t, grace, "GET", `/api/boards/${board.id}`)).status).toBe(200);
    expect(
      (await api(t, grace, "POST", `/api/boards/${board.id}/cards`, { columnId: col, title: "x" })).status,
    ).toBe(403);

    await api(t, ada, "PATCH", `/api/boards/${board.id}/members/${grace.user.id}`, { role: "editor" });
    expect(
      (await api(t, grace, "POST", `/api/boards/${board.id}/cards`, { columnId: col, title: "x" })).status,
    ).toBe(201);
    expect((await api(t, grace, "PATCH", `/api/boards/${board.id}`, { title: "Mine" })).status).toBe(403);
    expect((await api(t, grace, "DELETE", `/api/boards/${board.id}`)).status).toBe(403);
  });

  it("lets members leave and owners remove them", async () => {
    const board = await newBoard();
    await api(t, ada, "POST", `/api/boards/${board.id}/members`, { email: "grace@test.dev" });
    expect((await api(t, grace, "DELETE", `/api/boards/${board.id}/members/${grace.user.id}`)).status).toBe(
      204,
    );
    expect((await api(t, grace, "GET", `/api/boards/${board.id}`)).status).toBe(404);
    expect((await api(t, ada, "DELETE", `/api/boards/${board.id}/members/${ada.user.id}`)).status).toBe(400);
  });

  it("unassigns cards of a removed member", async () => {
    const board = await newBoard();
    await api(t, ada, "POST", `/api/boards/${board.id}/members`, { email: "grace@test.dev" });
    const card = (
      await api(t, ada, "POST", `/api/boards/${board.id}/cards`, {
        columnId: board.columns[0].id,
        title: "a",
      })
    ).body.card;
    await api(t, ada, "PATCH", `/api/cards/${card.id}`, { assigneeId: grace.user.id });
    await api(t, ada, "DELETE", `/api/boards/${board.id}/members/${grace.user.id}`);
    const after = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board.cards[0];
    expect(after.assigneeId).toBeNull();
  });

  it("refuses to add unknown emails", async () => {
    const board = await newBoard();
    const res = await api(t, ada, "POST", `/api/boards/${board.id}/members`, { email: "nobody@test.dev" });
    expect(res.status).toBe(404);
  });

  it("orders, inserts and moves columns", async () => {
    const board = await newBoard();
    const [todo, doing, review, done] = board.columns;
    const ins = await api(t, ada, "POST", `/api/boards/${board.id}/columns`, {
      title: "Blocked",
      afterId: doing.id,
    });
    expect(ins.status).toBe(201);
    await api(t, ada, "POST", `/api/columns/${done.id}/move`, { beforeId: null, afterId: todo.id });
    const cols = (await api(t, ada, "GET", `/api/boards/${board.id}`)).body.board.columns.map(
      (c: any) => c.title,
    );
    expect(cols).toEqual(["Done", "To do", "In progress", "Blocked", "Review"]);
    expect(review).toBeTruthy();
  });

  it("deletes a board with everything in it", async () => {
    const board = await newBoard();
    await api(t, ada, "POST", `/api/boards/${board.id}/cards`, { columnId: board.columns[0].id, title: "a" });
    expect((await api(t, ada, "DELETE", `/api/boards/${board.id}`)).status).toBe(204);
    expect((await api(t, ada, "GET", `/api/boards/${board.id}`)).status).toBe(404);
  });

  it("records an activity log", async () => {
    const board = await newBoard();
    await api(t, ada, "POST", `/api/boards/${board.id}/cards`, {
      columnId: board.columns[0].id,
      title: "Write tests",
    });
    const res = await api(t, ada, "GET", `/api/boards/${board.id}/activity`);
    expect(res.body.activity[0].summary).toBe("created “Write tests”");
    expect(res.body.activity[0].actor.name).toBe("Ada");
  });
});
