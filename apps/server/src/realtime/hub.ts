// WebSocket rooms (one per board), event fan-out and presence.
import type { WebSocket } from "ws";
import type { FastifyBaseLogger } from "fastify";
import {
  REACTIONS,
  type ClientMessage,
  type PresenceUser,
  type ServerEnvelope,
  type User,
} from "@flowboard/shared";
import type { BusMessage, EventBus } from "./bus.js";

interface Connection {
  socket: WebSocket;
  user: User;
  boardId: string;
  clientId: string;
  editingCardId: string | null;
  alive: boolean;
  lastCursor: number;
  lastBurst: number;
}

interface RemotePresence {
  users: PresenceUser[];
  at: number;
}

const HEARTBEAT_MS = 15_000;
const REMOTE_PRESENCE_TTL_MS = 40_000;
// Per-connection rate limits for ephemeral messages.
const CURSOR_INTERVAL_MS = 40;
const BURST_INTERVAL_MS = 250;
const MAX_COORD = 100_000;

export class Hub {
  private rooms = new Map<string, Set<Connection>>();
  // boardId -> instanceId -> users connected to that other instance
  private remote = new Map<string, Map<string, RemotePresence>>();
  private timer: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly bus: EventBus,
    private readonly instanceId: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  start() {
    this.unsubscribe = this.bus.subscribe((msg) => this.onBusMessage(msg));
    this.timer = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
    this.timer.unref();
  }

  stop() {
    this.unsubscribe?.();
    if (this.timer) clearInterval(this.timer);
    for (const room of this.rooms.values())
      for (const c of room) c.socket.close(1001, "server shutting down");
    this.rooms.clear();
  }

  connectionCount() {
    let n = 0;
    for (const room of this.rooms.values()) n += room.size;
    return n;
  }

  join(socket: WebSocket, user: User, boardId: string, clientId: string) {
    const conn: Connection = {
      socket,
      user,
      boardId,
      clientId,
      editingCardId: null,
      alive: true,
      lastCursor: 0,
      lastBurst: 0,
    };
    let room = this.rooms.get(boardId);
    if (!room) this.rooms.set(boardId, (room = new Set()));
    room.add(conn);

    socket.on("pong", () => (conn.alive = true));
    socket.on("message", (data) => this.onClientMessage(conn, data.toString()));
    socket.on("close", () => {
      room.delete(conn);
      this.relay(conn, { type: "cursor", user: this.cursorUser(conn), x: null, y: null });
      if (room.size === 0) this.rooms.delete(boardId);
      void this.presenceChanged(boardId);
    });
    void this.presenceChanged(boardId);
  }

  private onClientMessage(conn: Connection, raw: string) {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }
    if (msg.type === "editing") {
      const cardId = typeof msg.cardId === "string" ? msg.cardId.slice(0, 64) : null;
      if (cardId !== conn.editingCardId) {
        conn.editingCardId = cardId;
        void this.presenceChanged(conn.boardId);
      }
    } else if (msg.type === "cursor") {
      const now = Date.now();
      if (now - conn.lastCursor < CURSOR_INTERVAL_MS) return;
      conn.lastCursor = now;
      const coord = (v: unknown) =>
        typeof v === "number" && Number.isFinite(v)
          ? Math.max(-MAX_COORD, Math.min(MAX_COORD, Math.round(v)))
          : null;
      const x = coord(msg.x);
      const y = coord(msg.y);
      this.relay(conn, {
        type: "cursor",
        user: this.cursorUser(conn),
        x: y === null ? null : x,
        y: x === null ? null : y,
      });
    } else if (msg.type === "burst") {
      const now = Date.now();
      if (now - conn.lastBurst < BURST_INTERVAL_MS) return;
      if (!(REACTIONS as readonly string[]).includes(msg.emoji)) return;
      conn.lastBurst = now;
      this.relay(conn, { type: "burst", user: this.cursorUser(conn), emoji: msg.emoji });
    } else if (msg.type === "ping") {
      conn.socket.send(JSON.stringify({ type: "pong" }));
    }
  }

  private cursorUser(c: Connection) {
    return { id: c.user.id, name: c.user.name, color: c.user.color };
  }

  /** Sends an ephemeral event to everyone else on the board, on every instance. */
  private relay(from: Connection, event: Extract<ServerEnvelope["event"], { type: "cursor" | "burst" }>) {
    const env: ServerEnvelope = {
      boardId: from.boardId,
      actorId: from.user.id,
      clientId: from.clientId,
      event,
    };
    const data = JSON.stringify(env);
    for (const c of this.rooms.get(from.boardId) ?? []) {
      if (c !== from && c.socket.readyState === c.socket.OPEN) c.socket.send(data);
    }
    this.bus.publish({ kind: "ephemeral", instanceId: this.instanceId, envelope: env }).catch(() => {});
  }

  /** Closes the sockets a user has open on a board (after losing access). */
  kick(boardId: string, userId: string | null) {
    for (const c of this.rooms.get(boardId) ?? []) {
      if (userId === null || c.user.id === userId) c.socket.close(4403, "access revoked");
    }
  }

  private onBusMessage(msg: BusMessage) {
    if (msg.kind === "presence") {
      if (msg.instanceId === this.instanceId) return;
      let boards = this.remote.get(msg.boardId);
      if (!boards) this.remote.set(msg.boardId, (boards = new Map()));
      boards.set(msg.instanceId, { users: msg.users, at: Date.now() });
      this.broadcastPresence(msg.boardId);
      return;
    }
    if (msg.kind === "ephemeral") {
      if (msg.instanceId !== this.instanceId) this.send(msg.envelope.boardId, msg.envelope);
      return;
    }
    const env = msg.envelope;
    if (env.boardId === "*") {
      for (const boardId of this.rooms.keys()) this.send(boardId, { ...env, boardId });
      return;
    }
    this.send(env.boardId, env);
    if (env.event.type === "member.removed") this.kick(env.boardId, env.event.userId);
    if (env.event.type === "board.deleted") this.kick(env.boardId, null);
  }

  private send(boardId: string, env: ServerEnvelope) {
    const room = this.rooms.get(boardId);
    if (!room) return;
    const data = JSON.stringify(env);
    for (const c of room) if (c.socket.readyState === c.socket.OPEN) c.socket.send(data);
  }

  private localUsers(boardId: string): PresenceUser[] {
    const byUser = new Map<string, PresenceUser>();
    for (const c of this.rooms.get(boardId) ?? []) {
      const prev = byUser.get(c.user.id);
      byUser.set(c.user.id, { ...c.user, editingCardId: c.editingCardId ?? prev?.editingCardId ?? null });
    }
    return [...byUser.values()];
  }

  private async presenceChanged(boardId: string) {
    this.broadcastPresence(boardId);
    try {
      await this.bus.publish({
        kind: "presence",
        instanceId: this.instanceId,
        boardId,
        users: this.localUsers(boardId),
      });
    } catch (err) {
      this.log.warn({ err }, "could not publish presence");
    }
  }

  private broadcastPresence(boardId: string) {
    const merged = new Map<string, PresenceUser>();
    const now = Date.now();
    for (const [instance, p] of this.remote.get(boardId) ?? []) {
      if (now - p.at > REMOTE_PRESENCE_TTL_MS) {
        this.remote.get(boardId)?.delete(instance);
        continue;
      }
      for (const u of p.users) merged.set(u.id, u);
    }
    for (const u of this.localUsers(boardId)) merged.set(u.id, u);
    this.send(boardId, {
      boardId,
      actorId: null,
      clientId: null,
      event: { type: "presence", users: [...merged.values()] },
    });
  }

  private heartbeat() {
    for (const [boardId, room] of this.rooms) {
      for (const c of room) {
        if (!c.alive) {
          c.socket.terminate(); // missed a whole heartbeat: the TCP connection is dead
          continue;
        }
        c.alive = false;
        c.socket.ping();
      }
      void this.presenceChanged(boardId);
    }
  }
}
