import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export function createPool(connectionString: string, max = 10) {
  return new pg.Pool({ connectionString, max });
}

export function createDb(pool: pg.Pool) {
  return drizzle({ client: pool, schema });
}

// Works both from src/db/ (tsx, tests) and from the bundled dist/.
const here = path.dirname(fileURLToPath(import.meta.url));
const defaultMigrationsDir =
  [path.resolve(here, "../../migrations"), path.resolve(here, "../migrations")].find((d) => existsSync(d)) ??
  "migrations";

/** Applies migrations/*.sql in order, once each, under an advisory lock. */
export async function migrate(pool: pg.Pool, dir = process.env.MIGRATIONS_DIR ?? defaultMigrationsDir) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(727274)");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await client.query(await readFile(path.join(dir, file), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      applied.push(file);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return applied;
}
