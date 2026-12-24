import assert from "node:assert/strict";
import { createRequire } from "node:module";

const server = createRequire(new URL("../apps/server/package.json", import.meta.url));
const { Client } = server("pg");
assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required");
const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

await db.connect();
try {
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout = '5s'");
  const tables = ["projects", "tasks", "task_deps", "runs", "events", "artifacts", "approvals"];
  const found = await db.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[])",
    [tables],
  );
  assert.equal(found.rowCount, tables.length, "Missing M1 tables");
  const indexes = await db.query(
    "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])",
    [["tasks_status_project_idx", "events_run_ts_idx"]],
  );
  const definitions = new Map(indexes.rows.map(row => [row.indexname, row.indexdef]));
  assert.match(definitions.get("tasks_status_project_idx"), /ON public\.tasks .*\(status, project_id\)/);
  assert.match(definitions.get("events_run_ts_idx"), /ON public\.events .*\(run_id, ts\)/);

  const project = await db.query(
    "INSERT INTO public.projects (name, repo_path, idea) VALUES ('M1 check', '.', 'temporary') RETURNING id",
  );
  const id = project.rows[0].id;
  const tasks = await db.query(
    `INSERT INTO public.tasks (project_id, spec_id, title, role, acceptance_criteria, max_attempts)
     SELECT $1, spec, spec, 'dev-be', ARRAY['test'], 2 FROM (VALUES ('a'), ('b')) AS specs(spec)
     RETURNING id`, [id],
  );
  const [a, b] = tasks.rows.map(row => row.id);
  const insert = "INSERT INTO public.task_deps (project_id, task_id, depends_on_id) VALUES ($1, $2, $3)";
  await db.query(insert, [id, b, a]);
  await assert.rejects(db.query(insert, [id, a, a]), { code: "23514", constraint: "no_self_dependency" });
} finally {
  try {
    await db.query("ROLLBACK");
  } finally {
    await db.end();
  }
}
console.log("M1 database checks passed. Test data rolled back.");
