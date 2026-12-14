import Fastify, { type FastifyServerOptions } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { z } from "zod";
import type { Config } from "./config.js";
import { createDb, createPool } from "./db/index.js";
import { Auth } from "./auth.js";
import { EventBus } from "./realtime/bus.js";
import { Hub } from "./realtime/hub.js";
import { errorHandler, idParam, parse } from "./http.js";
import { loadUser, requireRole, type Ctx } from "./model.js";
import { authRoutes } from "./routes/auth.js";
import { boardRoutes } from "./routes/boards.js";
import { cardRoutes } from "./routes/cards.js";
import { socialRoutes } from "./routes/social.js";

const liveQuery = z.object({ clientId: z.string().min(1).max(64) });

export async function buildApp(cfg: Config, opts: FastifyServerOptions = {}) {
  const app = Fastify({
    logger: { level: cfg.logLevel },
    trustProxy: true,
    bodyLimit: 256 * 1024,
    ...opts,
  });

  const pool = createPool(cfg.databaseUrl);
  const db = createDb(pool);
  const auth = new Auth({ jwtSecret: cfg.jwtSecret, cookieSecure: cfg.cookieSecure });
  const bus = new EventBus(pool, cfg.databaseUrl, app.log);
  const hub = new Hub(bus, cfg.instanceId, app.log);
  const ctx: Ctx = { db, auth, bus, hub };

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(websocket, { options: { maxPayload: 4096 } });
  app.setErrorHandler(errorHandler);

  app.get("/api/health", async () => {
    await pool.query("SELECT 1");
    return { ok: true, instance: cfg.instanceId, connections: hub.connectionCount() };
  });

  authRoutes(app, ctx);
  boardRoutes(app, ctx);
  cardRoutes(app, ctx);
  socialRoutes(app, ctx);

  // Live updates for one board. Authentication and the membership check run
  // before the upgrade, so unauthorized clients get a plain HTTP error.
  app.get(
    "/api/boards/:id/live",
    {
      websocket: true,
      preValidation: async (req) => {
        const userId = await auth.requireUserId(req);
        const { id } = parse(idParam, req.params);
        parse(liveQuery, req.query);
        await requireRole(db, id, userId, "viewer");
        (req as { userId?: string }).userId = userId;
      },
    },
    async (socket, req) => {
      const { id } = req.params as { id: string };
      const { clientId } = req.query as { clientId: string };
      const user = await loadUser(db, (req as { userId?: string }).userId!);
      hub.join(socket, user, id, clientId);
    },
  );

  app.addHook("onReady", async () => {
    await bus.start();
    hub.start();
  });
  app.addHook("preClose", async () => {
    hub.stop();
  });
  app.addHook("onClose", async () => {
    await bus.stop();
    await pool.end();
  });

  return { app, ctx, pool };
}
