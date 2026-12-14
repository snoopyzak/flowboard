import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import type { ServerEnvelope } from "@flowboard/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { migrate } from "../src/db/index.js";

export const TEST_DATABASE_URL =
  process.env.FLOWBOARD_TEST_DATABASE_URL ?? "postgres://flowboard:flowboard@localhost:5432/flowboard_test";

export type TestApp = Awaited<ReturnType<typeof startApp>>;

/** Builds an app against the test database, migrated and emptied. */
export async function startApp(instanceId = "test") {
  const cfg = { ...loadConfig({ DATABASE_URL: TEST_DATABASE_URL, LOG_LEVEL: "silent" }), instanceId };
  const built = await buildApp(cfg, { logger: false });
  await migrate(built.pool);
  await built.app.ready();
  return built;
}

export async function resetDb(t: TestApp) {
  await t.pool.query(
    "TRUNCATE users, boards, board_members, columns, cards, comments, activity, card_reactions, board_invites CASCADE",
  );
}

export interface Session {
  cookie: string;
  user: { id: string; email: string; name: string; color: string; guest: boolean };
}

let ipCounter = 1;

export async function register(t: TestApp, name: string): Promise<Session> {
  const res = await t.app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: { email: `${name.toLowerCase()}@test.dev`, name, password: "password123" },
    // A fresh address per call keeps the auth rate limit out of unrelated tests.
    remoteAddress: `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`,
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === "fb_session")!;
  return { cookie: `fb_session=${cookie.value}`, user: res.json().user };
}

/** Sends an authenticated request and returns status and parsed body. */
export async function api<T = any>(
  t: TestApp,
  s: Session | null,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<{ status: number; body: T }> {
  const res = await t.app.inject({
    method,
    url,
    payload: payload as object | undefined,
    headers: s ? { cookie: s.cookie, "x-client-id": `client-${s.user.name}` } : {},
  });
  return { status: res.statusCode, body: res.body ? res.json() : (undefined as T) };
}

export async function listen(t: TestApp) {
  await t.app.listen({ port: 0, host: "127.0.0.1" });
  return (t.app.server.address() as AddressInfo).port;
}

/** A WebSocket client that records every envelope it receives. */
export async function connect(port: number, s: Session, boardId: string, clientId = "ws-client") {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/boards/${boardId}/live?clientId=${clientId}`, {
    headers: { cookie: s.cookie },
  });
  const received: ServerEnvelope[] = [];
  const waiters: Array<() => void> = [];
  ws.on("message", (data) => {
    received.push(JSON.parse(data.toString()));
    for (const w of waiters.splice(0)) w();
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once("error", reject);
  });

  /** Resolves with the first received envelope matching `pred`. */
  async function waitFor(pred: (e: ServerEnvelope) => boolean, timeoutMs = 3000): Promise<ServerEnvelope> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const hit = received.find(pred);
      if (hit) return hit;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out; got ${received.map((e) => e.event.type).join(", ")}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
  return { ws, received, waitFor, close: () => ws.close() };
}
