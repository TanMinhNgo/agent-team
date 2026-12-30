import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ApiErrorResponse, ProjectDetail, ProjectList, ProjectPlan, ProjectStreamMessage,
  ProjectSummary, RunEventList, RunList, SettingsView, StatusView, TaskView, type ApiPlanTask,
} from "@agent-team/shared";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "./app.js";
import { activity, approvals, events, projects, runs, taskDeps, tasks } from "./db/schema.js";
import { database, loadEnv, rootPath, RuntimeEnv } from "./runtime.js";

const origin = "http://localhost:3000";
const owned: string[] = [];
let api: string;
let dir: string | undefined;
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let connection: ReturnType<typeof database> | undefined;

beforeAll(async () => {
  loadEnv();
  const env = RuntimeEnv.parse(process.env);
  const url = new URL(env.DATABASE_URL);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw Error("Tests require local Postgres");
  url.search = "";
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 2000 });
  try {
    await admin.connect();
    const { rowCount } = await admin.query("select 1 from pg_database where datname = 'agent_team_test'");
    if (!rowCount) {
      await admin.query("create database agent_team_test").catch((error: pg.DatabaseError) => {
        if (error.code !== "42P04" && error.code !== "23505") throw error;
      });
    }
  } finally {
    await admin.end();
  }
  url.pathname = "/agent_team_test";
  connection = database(url.href);
  const { rows } = await connection.pool.query("select current_database() as name");
  if (rows[0]?.name !== "agent_team_test") throw Error("Unsafe test database");
  await migrate(connection.db, { migrationsFolder: join(rootPath, "apps/server/drizzle") });
  dir = await mkdtemp(join(tmpdir(), "agent-team-test-"));
  const configDir = join(dir, "config");
  await cp(join(rootPath, "config"), configDir, { recursive: true });
  app = await createApp({ db: connection.db, configDir, redisUrl: env.REDIS_URL, webOrigin: origin });
  await app.listen(0, "127.0.0.1");
  api = (await app.getUrl()) + "/api";
});

afterAll(async () => {
  try {
    await app?.close();
    if (owned.length) await connection!.db.transaction(async tx => {
      const ids = tx.select({ id: tasks.id }).from(tasks).where(inArray(tasks.projectId, owned));
      await tx.delete(runs).where(inArray(runs.taskId, ids));
      await tx.delete(approvals).where(inArray(approvals.projectId, owned));
      await tx.delete(activity).where(inArray(activity.projectId, owned));
      await tx.delete(taskDeps).where(inArray(taskDeps.projectId, owned));
      await tx.delete(tasks).where(inArray(tasks.projectId, owned));
      await tx.delete(projects).where(inArray(projects.id, owned));
    });
  } finally {
    await connection?.pool.end();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function call(path: string, method = "GET", body?: unknown, from: string | null = origin) {
  const headers: Record<string, string> = {};
  if (from) headers.Origin = from;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(api + path, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
}
async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(ApiErrorResponse.parse(await response.json()).code).toBe(code);
}
const input = () => ({ name: "Integration", idea: "Add a test", repoMode: "new", repoPath: join(dir!, randomUUID()) });
const task = (id: string, dependsOn: string[] = []): ApiPlanTask => ({
  id, title: "Task " + id, goal: "Write code", role: "dev-be", cli: "codex",
  reviewer: "claude", acceptanceCriteria: ["Test passes"], maxAttempts: 3, dependsOn,
});
async function create(body = input()) {
  const response = await call("/projects", "POST", body);
  expect(response.status).toBe(201);
  const row = ProjectSummary.parse(await response.json());
  owned.push(row.id);
  return "/projects/" + row.id;
}
async function detail(path: string) {
  return ProjectDetail.parse(await (await call(path)).json());
}
async function submit(path: string, members: ApiPlanTask[]) {
  const response = await call(path + "/plan", "POST", { tasks: members });
  expect(response.status).toBe(201);
  return ProjectPlan.parse(await response.json());
}

it("checks Host and Origin, handles CORS and rejects invalid requests", async () => {
  const badHost = await new Promise<{ status?: number; body: string }>((resolve, reject) => {
    request(api + "/projects", { headers: { Host: "attacker.invalid" } }, res => {
      let body = "";
      res.setEncoding("utf8").on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    }).on("error", reject).end();
  });
  expect(badHost.status).toBe(403);
  expect(JSON.parse(badHost.body).code).toBe("BAD_HOST");
  await error(await call("/projects", "POST", input(), "http://attacker.invalid"), 403, "BAD_ORIGIN");
  await error(await call("/projects", "POST", input(), null), 403, "BAD_ORIGIN");
  await error(await call("/projects", "POST", { ...input(), extra: true }), 400, "VALIDATION_ERROR");
  await error(await call("/projects", "POST", { ...input(), repoPath: "relative" }), 400, "INVALID_REPO_PATH");
  await error(await call("/projects", "POST", { ...input(), repoPath: rootPath }), 400, "INVALID_REPO_PATH");
  const existing = await create({ ...input(), repoMode: "existing", repoPath: rootPath });
  expect((await detail(existing)).repoMode).toBe("existing");
  await error(await call("/projects/not-a-uuid"), 400, "VALIDATION_ERROR");
  await error(await call("/projects?unexpected=1"), 400, "VALIDATION_ERROR");
  const preflight = await fetch(api + "/projects", { method: "OPTIONS", headers: {
    Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type",
  } });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);
});

it("rejects cyclic plans and serializes double approval after a revised draft", async () => {
  const path = await create();
  expect((await detail(path)).phase).toBe("planning");
  await error(await call(path + "/plan"), 404, "NOT_FOUND");
  await submit(path, [task("a", ["b"]), task("b", ["a"])]);
  await error(await call(path + "/plan/approve", "POST"), 422, "INVALID_PLAN");
  const target = (await detail(path)).tasks[0]!;
  const patch = await call(path + "/plan/tasks/" + target.id, "PATCH", { goal: "Revised draft" });
  expect(ProjectPlan.parse(await patch.json()).tasks.find(t => t.id === target.specId)?.goal).toBe("Revised draft");
  expect((await call(path + "/plan/ask-lead", "POST")).status).toBe(200);
  await error(await call(path + "/plan/ask-lead", "POST"), 409, "CONFLICT");
  await submit(path, [task("a"), task("b", ["a"])]);
  const responses = await Promise.all([call(path + "/plan/approve", "POST"), call(path + "/plan/approve", "POST")]);
  expect(responses.map(res => res.status).sort((a, b) => a - b)).toEqual([200, 409]);
  for (const res of responses) {
    if (res.ok) expect(ProjectSummary.parse(await res.json()).counts).toMatchObject({ ready: 1, blocked: 1 });
    else await error(res, 409, "CONFLICT");
  }
  const project = await detail(path);
  expect(ProjectList.parse(await (await call("/projects")).json()).find(row => row.id === project.id)?.phase).toBe("running");
  expect(await connection!.db.select().from(approvals).where(eq(approvals.projectId, project.id))).toHaveLength(1);
});

it("applies every task action and rejects duplicate clicks", async () => {
  const path = await create();
  await submit(path, [task("approve"), task("dependent", ["approve"]), task("changes"), task("retry"), task("resume"), task("stop")]);
  expect((await call(path + "/plan/approve", "POST")).status).toBe(200);
  const members = (await detail(path)).tasks;
  const id = (spec: string) => members.find(t => t.specId === spec)!.id;
  const db = connection!.db;
  await db.update(tasks).set({ status: "awaiting_approval", attempts: 1 }).where(inArray(tasks.id, [id("approve"), id("changes")]));
  await db.update(tasks).set({ status: "failed", attempts: 3 }).where(eq(tasks.id, id("retry")));
  await db.update(tasks).set({ status: "paused", pausedFrom: "reviewing", attempts: 1 }).where(eq(tasks.id, id("resume")));
  await db.update(tasks).set({ status: "running", attempts: 1 }).where(eq(tasks.id, id("stop")));
  const [run] = await db.insert(runs).values({ taskId: id("stop"), cli: "codex", status: "running" }).returning();
  for (const [spec, verb, body, status, attempts] of [
    ["approve", "approve", undefined, "done", 1],
    ["changes", "request-changes", { note: "Show the result" }, "changes_requested", 1],
    ["retry", "retry", undefined, "ready", 0],
    ["resume", "resume", undefined, "reviewing", 1],
    ["stop", "stop", { runId: run!.id }, "failed", 1],
  ] as const) {
    const endpoint = path + "/tasks/" + id(spec) + "/" + verb;
    const response = await call(endpoint, "POST", body);
    expect(response.status).toBe(200);
    expect(TaskView.parse(await response.json())).toMatchObject({ status, attempts });
    await error(await call(endpoint, "POST", body), 409, "CONFLICT");
  }
  const updated = await detail(path);
  expect(updated.tasks.find(t => t.specId === "dependent")?.status).toBe("ready");
  expect(updated.tasks.find(t => t.specId === "changes")?.note).toBe("Show the result");
  expect(updated.tasks.find(t => t.specId === "stop")?.runs[0]?.status).toBe("failed");
  expect(updated.feed.filter(item => item.taskId)).toHaveLength(5);
});

it("lists runs across projects with their tokens and log", async () => {
  const path = await create();
  await submit(path, [task("a")]);
  const member = (await detail(path)).tasks[0]!;
  const db = connection!.db;
  const [run] = await db.insert(runs).values({ taskId: member.id, cli: "claude", status: "succeeded" }).returning();
  const lead = (await db.insert(runs).values({ projectId: path.split("/").at(-1)!, kind: "lead", cli: "codex", status: "failed" }).returning())[0]!;
  try {
    await db.insert(events).values({ runId: run!.id, payload: { type: "result", payload: { total_cost_usd: 0.5, usage: { input_tokens: 10, output_tokens: 4 } } } });
    const list = RunList.parse(await (await call("/runs")).json());
    expect(list.find(r => r.id === run!.id)).toMatchObject({
      kind: "work", projectName: "Integration", task: { id: member.id, specId: "a" }, usage: { input: 10, output: 4, costUsd: 0.5 },
    });
    expect(list.find(r => r.id === lead.id)).toMatchObject({ kind: "lead", projectId: lead.projectId, task: null, usage: null });
    expect(RunEventList.parse(await (await call(`/runs/${run!.id}/events`)).json())).toHaveLength(1);
    await error(await call(`/runs/${randomUUID()}/events`), 404, "NOT_FOUND");
    await error(await call("/runs/nope/events"), 400, "VALIDATION_ERROR");
  } finally {
    await db.delete(events).where(eq(events.runId, run!.id));
    await db.delete(runs).where(eq(runs.id, lead.id));
  }
});

it("delivers project and task updates over SSE", async () => {
  const path = await create();
  await error(await call("/projects/" + randomUUID() + "/stream"), 404, "NOT_FOUND");
  const controller = new AbortController();
  const response = await fetch(api + path + "/stream", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  async function next() {
    while (true) {
      const index = buffer.indexOf("\n\n");
      if (index >= 0) {
        const frame = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const data = frame.split("\n").find(line => line.startsWith("data: "));
        if (data) return ProjectStreamMessage.parse(JSON.parse(data.slice(6)));
      } else {
        const chunk = await reader.read();
        if (chunk.done) throw Error("SSE closed");
        buffer += chunk.value;
      }
    }
  }
  const projectId = path.split("/").at(-1);
  try {
    expect(await next()).toEqual({ type: "connected", projectId });
    await submit(path, [task("a")]);
    expect(await next()).toEqual({ type: "project.updated", projectId });
    const taskId = (await detail(path)).tasks[0]!.id;
    expect((await call(path + "/plan/tasks/" + taskId, "PATCH", { goal: "New goal" })).status).toBe(200);
    expect(await next()).toEqual({ type: "task.updated", projectId, taskId });
  } finally {
    controller.abort();
    await reader.cancel().catch(() => {});
  }
});

it("persists validated settings and exposes dependency health", async () => {
  const before = SettingsView.parse(await (await call("/settings")).json());
  await error(await call("/settings/concurrency", "PUT", { codex: 0 }), 400, "VALIDATION_ERROR");
  await error(await call("/settings/rules/invalid", "PUT", { content: "test" }), 400, "VALIDATION_ERROR");
  const concurrency = { ...before.concurrency, codex: before.concurrency.codex === 5 ? 6 : 5 };
  const roles = { ...before.roles, custom: { cli: "codex", reviewer: "claude", allowedTools: ["Read"] } };
  expect((await call("/settings/concurrency", "PUT", concurrency)).status).toBe(200);
  expect((await call("/settings/roles", "PUT", { roles })).status).toBe(200);
  expect((await call("/settings/rules/global", "PUT", { content: "# Test" })).status).toBe(200);
  expect(SettingsView.parse(await (await call("/settings")).json())).toMatchObject({ concurrency, roles, rules: { global: "# Test" } });
  const status = StatusView.parse(await (await call("/status")).json());
  expect(status.postgres).toBe("up");
  expect(status.queues.find(q => q.cli === "codex")?.capacity).toBe(concurrency.codex);
});
