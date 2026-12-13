import { randomUUID } from "node:crypto";
import os from "node:os";

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  jwtSecret: string;
  cookieSecure: boolean;
  instanceId: string;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  const jwtSecret = env.JWT_SECRET ?? "";
  if (production && jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters in production");
  }
  return {
    port: Number(env.PORT ?? 3001),
    host: env.HOST ?? "0.0.0.0",
    databaseUrl: env.DATABASE_URL ?? "postgres://flowboard:flowboard@localhost:5432/flowboard",
    jwtSecret: jwtSecret || "dev-only-secret-change-me-dev-only-secret",
    cookieSecure: env.COOKIE_SECURE === "true",
    instanceId: env.INSTANCE_ID ?? `${os.hostname()}-${randomUUID().slice(0, 8)}`,
    logLevel: env.LOG_LEVEL ?? (production ? "info" : "debug"),
  };
}
