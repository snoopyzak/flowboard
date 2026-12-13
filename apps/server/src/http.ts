import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, what);
export const forbidden = (msg = "You don't have access to this") => new HttpError(403, msg);
export const conflict = (msg: string) => new HttpError(409, msg);
export const badRequest = (msg: string) => new HttpError(400, msg);

/** Validates a request body against a zod schema, throwing a 400 on failure. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.join(".");
    throw new HttpError(400, field ? `${field}: ${issue?.message}` : (issue?.message ?? "Invalid request"));
  }
  return result.data;
}

export const idParam = z.object({ id: z.uuid("Invalid id") });

export function errorHandler(err: unknown, req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof HttpError) {
    return reply.status(err.status).send({ error: err.message, ...err.extra });
  }
  const e = err as { statusCode?: number; message?: string; code?: string };
  if (e.code === "23505") return reply.status(409).send({ error: "Already exists" });
  if (e.statusCode && e.statusCode < 500) {
    return reply.status(e.statusCode).send({ error: e.message });
  }
  req.log.error({ err }, "unhandled error");
  return reply.status(500).send({ error: "Internal server error" });
}
