// Cross-instance event bus on top of PostgreSQL LISTEN/NOTIFY.
//
// Every server instance LISTENs on one channel. A change made through
// instance A is NOTIFYed and delivered to the WebSocket clients of every
// instance, so the app scales horizontally behind a load balancer without
// sticky sessions or an extra broker such as Redis.
import pg from "pg";
import type { FastifyBaseLogger } from "fastify";
import type { PresenceUser, ServerEnvelope } from "@flowboard/shared";

const CHANNEL = "flowboard_events";
// NOTIFY payloads are limited to 8000 bytes.
const MAX_PAYLOAD = 7900;

export type BusMessage =
  | { kind: "event"; envelope: ServerEnvelope }
  | { kind: "presence"; instanceId: string; boardId: string; users: PresenceUser[] }
  // Cursors and emoji bursts: delivered live, never stored.
  | { kind: "ephemeral"; instanceId: string; envelope: ServerEnvelope };

export class EventBus {
  private client: pg.Client | null = null;
  private handlers = new Set<(msg: BusMessage) => void>();
  private stopped = false;

  constructor(
    private readonly pool: pg.Pool,
    private readonly connectionString: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  async start() {
    this.stopped = false;
    await this.connect();
  }

  private async connect() {
    const client = new pg.Client({ connectionString: this.connectionString });
    client.on("notification", (n) => {
      if (!n.payload) return;
      let msg: BusMessage;
      try {
        msg = JSON.parse(n.payload) as BusMessage;
      } catch {
        return;
      }
      for (const h of this.handlers) h(msg);
    });
    client.on("error", (err) => {
      this.log.warn({ err }, "event bus connection error; reconnecting");
      this.reconnect();
    });
    client.on("end", () => this.reconnect());
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
    this.client = client;
  }

  private reconnecting = false;
  private reconnect() {
    if (this.stopped || this.reconnecting) return;
    this.reconnecting = true;
    this.client = null;
    const attempt = async () => {
      if (this.stopped) return;
      try {
        await this.connect();
        this.reconnecting = false;
        this.log.info("event bus reconnected");
        // Events may have been missed while disconnected: tell clients to refetch.
        for (const h of this.handlers) h({ kind: "event", envelope: RESYNC_ALL });
      } catch {
        setTimeout(attempt, 1000);
      }
    };
    setTimeout(attempt, 500);
  }

  subscribe(handler: (msg: BusMessage) => void) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async publish(msg: BusMessage) {
    let payload = JSON.stringify(msg);
    if (Buffer.byteLength(payload) > MAX_PAYLOAD) {
      if (msg.kind !== "event") return; // presence and cursors are small; drop rather than resync
      // Too big to inline: clients will refetch the board instead.
      payload = JSON.stringify({
        kind: "event",
        envelope: { ...msg.envelope, event: { type: "resync" } },
      } satisfies BusMessage);
    }
    await this.pool.query("SELECT pg_notify($1, $2)", [CHANNEL, payload]);
  }

  async stop() {
    this.stopped = true;
    const c = this.client;
    this.client = null;
    if (c) await c.end().catch(() => {});
  }
}

/** Sentinel envelope meaning "every board should resync". */
export const RESYNC_ALL: ServerEnvelope = {
  boardId: "*",
  actorId: null,
  clientId: null,
  event: { type: "resync" },
};
