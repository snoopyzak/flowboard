import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";
import { migrate } from "./db/index.js";

const cfg = loadConfig();
const { app, pool } = await buildApp(cfg);

const applied = await migrate(pool);
if (applied.length) app.log.info({ applied }, "migrations applied");

await app.listen({ port: cfg.port, host: cfg.host });
app.log.info({ instance: cfg.instanceId }, "flowboard server ready");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, "shutting down");
    app
      .close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  });
}
