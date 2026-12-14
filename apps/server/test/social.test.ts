import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, connect, listen, register, resetDb, startApp, type Session, type TestApp } from "./helpers.js";

let a: TestApp;
let b: TestApp;
let portA: number;
let portB: number;
let ada: Session;
let board: any;
const sockets: Array<{ close: () => void }> = [];

beforeAll(async () => {
  a = await startApp("social-a");
  b = await startApp("social-b");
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
  board = (await api(a, ada, "POST", "/api/boards", { title: "Trip", theme: "sunset", emoji: "🌴" })).body
    .board;
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.close();
});

async function guest(name: string): Promise<Session> {
  const res = await a.app.inject({
    method: "POST",
    url: "/api/auth/guest",
    payload: { name },
    remoteAddress: `10.9.0.${Math.floor(Math.random() * 250)}`,
  });
  expect(res.statusCode).toBe(201);
  const cookie = res.cookies.find((c) => c.name === "fb_session")!;
  return { cookie: `fb_session=${cookie.value}`, user: res.json().user };
}

describe("themes", () => {
  it("stores and updates the board theme and emoji", async () => {
    expect(board).toMatchObject({ theme: "sunset", emoji: "🌴" });
    const res = await api(a, ada, "PATCH", `/api/boards/${board.id}`, { theme: "ocean", emoji: "🏖️" });
    expect(res.body.board).toMatchObject({ theme: "ocean", emoji: "🏖️" });
    expect((await api(a, ada, "PATCH", `/api/boards/${board.id}`, { theme: "neon-nope" })).status).toBe(400);
    const list = await api(a, ada, "GET", "/api/boards");
    expect(list.body.boards[0]).toMatchObject({ theme: "ocean", emoji: "🏖️" });
  });
});

describe("invite links", () => {
  it("lets a guest join a board with just a name", async () => {
    const inv = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, { role: "editor" });
    expect(inv.status).toBe(201);
    const token = inv.body.invite.token;
    // Asking again returns the same active link.
    expect(
      (await api(a, ada, "POST", `/api/boards/${board.id}/invites`, { role: "editor" })).body.invite.token,
    ).toBe(token);

    const preview = await api(a, null, "GET", `/api/invites/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.invite).toMatchObject({
      board: { title: "Trip", emoji: "🌴" },
      role: "editor",
      invitedBy: "Ada",
      memberCount: 1,
    });

    const sam = await guest("Sam");
    expect(sam.user.guest).toBe(true);
    expect((await api(a, sam, "GET", `/api/boards/${board.id}`)).status).toBe(404);
    const join = await api(a, sam, "POST", `/api/invites/${token}/accept`);
    expect(join.body).toEqual({ boardId: board.id, joined: true });
    const seen = await api(a, sam, "GET", `/api/boards/${board.id}`);
    expect(seen.body.board.role).toBe("editor");
    // Joining twice is harmless.
    expect((await api(a, sam, "POST", `/api/invites/${token}/accept`)).body.joined).toBe(false);
  });

  it("never downgrades an existing member", async () => {
    const inv = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, { role: "viewer" });
    await api(a, ada, "POST", `/api/invites/${inv.body.invite.token}/accept`);
    expect((await api(a, ada, "GET", `/api/boards/${board.id}`)).body.board.role).toBe("owner");
  });

  it("stops working once revoked, and only owners manage links", async () => {
    const inv = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, {});
    const token = inv.body.invite.token;
    const grace = await register(a, "Grace");
    await api(a, grace, "POST", `/api/invites/${token}/accept`);
    expect((await api(a, grace, "POST", `/api/boards/${board.id}/invites`, {})).status).toBe(403);
    expect((await api(a, grace, "GET", `/api/boards/${board.id}/invites`)).status).toBe(403);

    expect((await api(a, ada, "DELETE", `/api/boards/${board.id}/invites/${token}`)).status).toBe(204);
    expect((await api(a, null, "GET", `/api/invites/${token}`)).status).toBe(404);
    const late = await guest("Late");
    expect((await api(a, late, "POST", `/api/invites/${token}/accept`)).status).toBe(404);
    // A fresh link can be made afterwards.
    const fresh = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, {});
    expect(fresh.body.invite.token).not.toBe(token);
  });
});

describe("reactions and covers", () => {
  it("toggles reactions per user and bumps the version", async () => {
    const card = (
      await api(a, ada, "POST", `/api/boards/${board.id}/cards`, {
        columnId: board.columns[0].id,
        title: "Book flights",
      })
    ).body.card;
    const inv = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, { role: "viewer" });
    const sam = await guest("Sam");
    await api(a, sam, "POST", `/api/invites/${inv.body.invite.token}/accept`);

    await api(a, ada, "POST", `/api/cards/${card.id}/reactions`, { emoji: "🎉" });
    const r = await api(a, sam, "POST", `/api/cards/${card.id}/reactions`, { emoji: "🎉" }); // viewers can react
    expect(r.status).toBe(200);
    expect(r.body.card.reactions).toEqual([{ emoji: "🎉", userIds: [ada.user.id, sam.user.id] }]);
    expect(r.body.card.version).toBe(3);

    const off = await api(a, ada, "POST", `/api/cards/${card.id}/reactions`, { emoji: "🎉" });
    expect(off.body.card.reactions).toEqual([{ emoji: "🎉", userIds: [sam.user.id] }]);
    expect((await api(a, ada, "POST", `/api/cards/${card.id}/reactions`, { emoji: "🦄" })).status).toBe(400);
  });

  it("sets and clears a cover colour", async () => {
    const card = (
      await api(a, ada, "POST", `/api/boards/${board.id}/cards`, {
        columnId: board.columns[0].id,
        title: "x",
      })
    ).body.card;
    expect(card.cover).toBeNull();
    expect((await api(a, ada, "PATCH", `/api/cards/${card.id}`, { cover: "teal" })).body.card.cover).toBe(
      "teal",
    );
    expect((await api(a, ada, "PATCH", `/api/cards/${card.id}`, { cover: null })).body.card.cover).toBeNull();
    expect((await api(a, ada, "PATCH", `/api/cards/${card.id}`, { cover: "plaid" })).status).toBe(400);
  });
});

describe("live cursors and bursts", () => {
  it("relays cursors and emoji bursts to others on every instance, but not back to the sender", async () => {
    const inv = await api(a, ada, "POST", `/api/boards/${board.id}/invites`, {});
    const sam = await guest("Sam");
    await api(a, sam, "POST", `/api/invites/${inv.body.invite.token}/accept`);

    const adaWs = await connect(portA, ada, board.id, "ada-tab");
    const samWs = await connect(portB, sam, board.id, "sam-tab");
    sockets.push(adaWs, samWs);
    await adaWs.waitFor((e: any) => e.event.type === "presence" && e.event.users.length === 2);

    adaWs.ws.send(JSON.stringify({ type: "cursor", x: 120.4, y: 80 }));
    const cur: any = await samWs.waitFor((e) => e.event.type === "cursor");
    expect(cur.event).toEqual({
      type: "cursor",
      user: { id: ada.user.id, name: "Ada", color: ada.user.color },
      x: 120,
      y: 80,
    });

    samWs.ws.send(JSON.stringify({ type: "burst", emoji: "🔥" }));
    const burst: any = await adaWs.waitFor((e) => e.event.type === "burst");
    expect(burst.event.emoji).toBe("🔥");
    expect(burst.event.user.name).toBe("Sam");

    samWs.ws.send(JSON.stringify({ type: "burst", emoji: "<script>" })); // not an allowed emoji: dropped
    await new Promise((r) => setTimeout(r, 300));
    expect(adaWs.received.filter((e) => e.event.type === "burst")).toHaveLength(1);
    expect(adaWs.received.some((e) => e.event.type === "cursor")).toBe(false);

    samWs.close();
    const gone: any = await adaWs.waitFor((e: any) => e.event.type === "cursor" && e.event.x === null);
    expect(gone.event.user.name).toBe("Sam");
  });
});
