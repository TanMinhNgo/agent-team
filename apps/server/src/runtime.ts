import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";

export const rootPath = fileURLToPath(new URL("../../../", import.meta.url));
export function loadEnv() {
  config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });
}
export function database(url: string) {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 2000, query_timeout: 5000 });
  pool.on("error", error => console.error("Idle database connection failed", error.message));
  return { pool, db: drizzle(pool) };
}
export type Database = ReturnType<typeof database>["db"];

export const RuntimeEnv = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url().default("redis://127.0.0.1:6379"),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  AGENT_WORKTREE_ROOT: z.string().min(1).optional(),
  AGY_PROFILE_DIR: z.string().min(1).optional(),
  AGENT_WORK_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  AGENT_READ_TIMEOUT_MS: z.coerce.number().int().positive().max(2_147_483_647).optional(),
  AGENT_BULLMQ_PREFIX: z.string().regex(/^[A-Za-z0-9_-]+$/).default("agent-team"),
  WEB_ORIGIN: z.url().refine(value => {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.origin === value;
  }, "Use an HTTP origin without a trailing slash").default("http://localhost:3000"),
});
