import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, connect, listen, register, resetDb, startApp, type Session, type TestApp } from "./helpers.js";

// Two app instances against one database: what runs behind a load balancer.
let a: TestApp;
let b: TestApp;
let portA: number;
let portB: number;
let ada: Session;
let grace: Session;
let board: any;
const sockets: Array<{ close: () => void }> = [];

beforeAll(async () => {
  a = await startApp("instance-a");
  b = await startApp("instance-b");
  portA = await listen(a);
  portB = await listen(b);
});
afterAll(async () => {
  await a.app.close();
  await b.app.close();
});
beforeEach(async () => {
  await resetDb(a);
  ada = await register(a, "Ada");
  grace = await register(a, "Grace");
  board = (await api(a, ada, "POST", "/api/boards", { title: "Live" })).body.board;
  await api(a, ada, "POST", `/api/boards/${board.id}/members`, { email: "grace@test.dev", role: "editor" });
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

async function open(...args: Parameters<typeof connect>) {
  const c = await connect(...args);
  sockets.push(c);
  return c;
}

describe("real-time", () => {
  it("rejects unauthenticated and non-member connections before upgrading", async () => {
    await expect(open(portA, { cookie: "", user: ada.user }, board.id)).rejects.toThrow("HTTP 401");
    const eve = await register(a, "Eve");
    await expect(open(portA, eve, board.id)).rejects.toThrow("HTTP 404");
  });

  it("delivers changes made through one instance to clients on another", async () => {
    const watcher = await open(portB, grace, board.id, "grace-tab");
    const res = await api(a, ada, "POST", `/api/boards/${board.id}/cards`, {
      columnId: board.columns[0].id,
      title: "Hello",
    });
    const env = await watcher.waitFor((e) => e.event.type === "card.upserted");
    expect(env.event).toMatchObject({
      type: "card.upserted",
      card: { id: res.body.card.id, title: "Hello" },
    });
    expect(env.actorId).toBe(ada.user.id);
    expect(env.clientId).toBe("client-Ada"); // lets the author's tab skip its own echo
    await watcher.waitFor((e) => e.event.type === "activity");
  });

  it("does not leak events to other boards", async () => {
    const other = (await api(a, ada, "POST", "/api/boards", { title: "Other" })).body.board;
    const watcher = await open(portA, ada, other.id);
    await api(a, ada, "POST", `/api/boards/${board.id}/cards`, { columnId: board.columns[0].id, title: "x" });
    await api(a, ada, "PATCH", `/api/boards/${other.id}`, { title: "Ping" });
    await watcher.waitFor((e) => e.event.type === "board.updated");
    expect(watcher.received.some((e) => e.event.type === "card.upserted")).toBe(false);
  });

  it("merges presence across instances and shows who is editing", async () => {
    const adaWs = await open(portA, ada, board.id, "ada-tab");
    const graceWs = await open(portB, grace, board.id, "grace-tab");
    const both = (e: any) => e.event.type === "presence" && e.event.users.length === 2;
    await adaWs.waitFor(both);
    await graceWs.waitFor(both);

    graceWs.ws.send(JSON.stringify({ type: "editing", cardId: "card-123" }));
    const env: any = await adaWs.waitFor(
      (e: any) =>
        e.event.type === "presence" && e.event.users.some((u: any) => u.editingCardId === "card-123"),
    );
    expect(env.event.users.find((u: any) => u.editingCardId === "card-123").name).toBe("Grace");

    graceWs.close();
    await adaWs.waitFor((e: any) => e.event.type === "presence" && e.event.users.length === 1);
  });

  it("disconnects a member when they are removed from the board", async () => {
    const graceWs = await open(portB, grace, board.id);
    const closed = new Promise<number>((resolve) => graceWs.ws.once("close", (code) => resolve(code)));
    await api(a, ada, "DELETE", `/api/boards/${board.id}/members/${grace.user.id}`);
    expect(await closed).toBe(4403);
  });
});
