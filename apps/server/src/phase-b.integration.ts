import { randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiErrorResponse, ProjectDetail, ProjectSummary, SettingsView, StatusView, TaskView } from "@agent-team/shared";
import { killProcessTree, processIdentity } from "@agent-team/adapters";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { createClient } from "redis";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { activity, approvals, events, projects, runs, taskDeps, tasks } from "./db/schema.js";
import { database, loadEnv, rootPath, RuntimeEnv } from "./runtime.js";
import { git } from "./workspace.js";

const origin = "http://localhost:3000";
const prefix = "agent-team-test-" + randomUUID();
const projectIds: string[] = [];
const fakeGh = fileURLToPath(new URL("./fixtures/fake-gh.mjs", import.meta.url));
let dir: string;
let env: ReturnType<typeof RuntimeEnv.parse>;
let db: ReturnType<typeof database>;
let app: Awaited<ReturnType<typeof createApp>>;
let api: string;

async function start() {
  app = await createApp({ db: db.db, webOrigin: origin, configDir: join(dir, "config"), redisUrl: env.REDIS_URL,
    executionOptions: { worktreeRoot: join(dir, "worktrees"), logs: join(dir, "logs"), prefix, pollMs: 100, quotaMs: 2000, githubMs: 300 } });
  await app.listen(0, "127.0.0.1");
  api = (await app.getUrl()) + "/api";
}

beforeAll(async () => {
  loadEnv();
  env = RuntimeEnv.parse(process.env);
  const url = new URL(env.DATABASE_URL);
  const redis = new URL(env.REDIS_URL);
  const local = ["127.0.0.1", "localhost", "[::1]"];
  if (!local.includes(url.hostname) || !local.includes(redis.hostname)) throw Error("Integration requires local Postgres and Redis");
  url.search = "";
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 2000 });
  await admin.connect();
  try {
    const exists = await admin.query("select 1 from pg_database where datname = 'agent_team_test'");
    if (!exists.rowCount) await admin.query("create database agent_team_test");
  } finally {
    await admin.end();
  }
  url.pathname = "/agent_team_test";
  db = database(url.href);
  const { rows } = await db.pool.query("select current_database() as name");
  if (rows[0]?.name !== "agent_team_test") throw Error("Unsafe test database");
  await migrate(db.db, { migrationsFolder: join(rootPath, "apps/server/drizzle") });
  dir = await mkdtemp(join(tmpdir(), "atb-"));
  await mkdir(join(dir, "config", "rules"), { recursive: true });
  await writeFile(join(dir, "config", "roles.yaml"), [
    "roles:", "  lead: { cli: claude, reviewer: codex, allowedTools: [Read, Grep, Glob] }",
    "  dev: { cli: claude, reviewer: codex, allowedTools: [Read, Edit, Write] }",
  ].join("\n"));
  await writeFile(join(dir, "config", "rules", "global.md"), "Test instructions");
  for (const key of ["CLAUDE_CLI_PATH", "CODEX_CLI_PATH", "CURSOR_CLI_PATH", "AGY_CLI_PATH"]) vi.stubEnv(key, fake);
  await copyFile(fakeGh, join(dir, "gh.mjs"));
  vi.stubEnv("GH_CLI_PATH", join(dir, "gh.mjs"));
  await start();
});

afterAll(async () => {
  await app?.close();
  try {
    if (projectIds.length) await db.db.transaction(async tx => {
      const ids = tx.select({ id: runs.id }).from(runs).where(inArray(runs.projectId, projectIds));
      await tx.delete(events).where(inArray(events.runId, ids));
      for (const table of [runs, approvals, activity, taskDeps, tasks]) {
        await tx.delete(table).where(inArray(table.projectId, projectIds));
      }
      await tx.delete(projects).where(inArray(projects.id, projectIds));
    });
    if (env && dir) {
      const redis = createClient({ url: env.REDIS_URL, socket: { connectTimeout: 2000, reconnectStrategy: false } });
      redis.on("error", () => {});
      await redis.connect();
      try {
        for await (const keys of redis.scanIterator({ MATCH: prefix + ":*" })) {
          if (keys.length) await redis.del(keys);
        }
      } finally {
        await redis.quit();
      }
    }
  } finally {
    vi.unstubAllEnvs();
    await db?.pool.end();
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

function call(path: string, body?: object) {
  return fetch(api + path, body === undefined ? undefined : { method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function ok(response: Response) {
  const data = await response.json();
  expect(response.ok, JSON.stringify(data)).toBe(true);
  return data;
}

async function setup(idea: string, leadCli: "claude" | "codex" | "cursor" = "claude") {
  const repoPath = join(dir, randomUUID().slice(0, 8));
  await mkdir(repoPath);
  await git(repoPath, "init", "--initial-branch=main");
  await writeFile(join(repoPath, "AGENTS.md"), "Original instructions\n");
  await writeFile(join(repoPath, "package.json"), JSON.stringify({ scripts: { test: "node check.cjs" } }));
  await writeFile(join(repoPath, "check.cjs"), 'const fs = require("node:fs"); if (fs.readFileSync("one.txt", "utf8") !== "PASS") { console.error("\\u001b[31mMissing --help flag\\u001b[0m"); process.exit(1); }');
  if (leadCli === "cursor") {
    await mkdir(join(repoPath, ".cursor"));
    await writeFile(join(repoPath, ".cursor", "cli.json"), '{"settings":"original"}');
  }
  await git(repoPath, "add", ".");
  await git(repoPath, "commit", "-m", "test: initialize");
  const project = ProjectSummary.parse(await ok(await call("/projects", { name: idea, idea, repoMode: "existing", repoPath, leadCli })));
  projectIds.push(project.id);
  return { project, repoPath, route: "/projects/" + project.id };
}

async function detail(route: string) {
  return ProjectDetail.parse(await ok(await call(route)));
}

async function waitTask(route: string, specId: string, status: TaskView["status"]) {
  return vi.waitFor(async () => {
    const task = (await detail(route)).tasks.find(task => task.specId === specId);
    expect(task?.status).toBe(status);
    return task!;
  }, { timeout: 35_000, interval: 150 });
}

async function approvedPlan(idea: string) {
  const fixture = await setup(idea);
  await vi.waitFor(async () => expect((await detail(fixture.route)).phase).toBe("plan_review"), { timeout: 15_000, interval: 100 });
  await ok(await call(fixture.route + "/plan/approve", {}));
  return fixture;
}

async function approve(route: string, task: TaskView) {
  return call(route + "/tasks/" + task.id + "/approve", {});
}

it.each(["codex", "cursor"] as const)("accepts a plan from the read-only %s Lead", async leadCli => {
  const { route, repoPath } = await setup("plan", leadCli);
  await vi.waitFor(async () => expect((await detail(route)).phase).toBe("plan_review"), { timeout: 20_000, interval: 150 });
  expect((await detail(route)).tasks.map(task => task.specId)).toEqual(["one"]);
  if (leadCli === "cursor") {
    expect(await readFile(join(repoPath, ".cursor", "cli.json"), "utf8")).toBe('{"settings":"original"}');
    expect(await git(repoPath, "status", "--porcelain")).toBe("");
  }
});

it("drives two dependent tasks through human merge and excludes generated files", async () => {
  const { route, repoPath } = await approvedPlan("dependent");
  const one = await waitTask(route, "one", "awaiting_approval");
  expect((await detail(route)).tasks.find(task => task.specId === "two")?.status).toBe("blocked");
  expect(one.evidence?.checks).toEqual([{ name: "test", ok: true, detail: "Kiểm tra thành công." }]);
  expect(one.evidence?.review?.pass).toBe(true);
  expect(one.evidence?.criteria).toEqual([{ text: "Chạy kiểm tra thành công.", met: null }]);
  expect(one.evidence?.files[0]?.path).toBe("one.txt");
  const mergedOne = TaskView.parse(await ok(await approve(route, one)));
  expect(mergedOne.status).toBe("done");
  expect((await git(repoPath, "rev-parse", "main")).trim()).toBe(mergedOne.mergedSha);
  const two = await waitTask(route, "two", "awaiting_approval");
  expect(TaskView.parse(await ok(await approve(route, two))).status).toBe("done");
  expect(await readFile(join(repoPath, "two.txt"), "utf8")).toBe("PASS");
  expect(await readFile(join(repoPath, "AGENTS.md"), "utf8")).toMatch(/^Original instructions\r?\n$/);
  expect(await git(repoPath, "ls-tree", "-r", "--name-only", "HEAD")).not.toMatch(/\.agent-tasks|GEMINI\.md|CLAUDE\.md/);
  for (const task of [one, two]) expect(await git(repoPath, "worktree", "list")).not.toContain(task.id);
});

it.each(["verify-retry", "review", "invalid-review", "unmet-criterion", "exhausted"])("handles %s across attempts", async idea => {
  const { route } = await approvedPlan(idea);
  const task = await waitTask(route, "one", ["exhausted", "invalid-review", "unmet-criterion"].includes(idea) ? "failed" : "awaiting_approval");
  expect(task.attempts).toBe(2);
  expect(task.runs.filter(run => run.kind === "work")).toHaveLength(2);
  if (idea === "review") expect(task.runs.filter(run => run.kind === "review")).toHaveLength(2);
  if (idea === "invalid-review") {
    expect(task.evidence?.review?.pass).toBe(false);
    expect(task.runs.filter(run => run.errorKind === "invalid_review")).toHaveLength(2);
  }
  if (idea === "unmet-criterion") {
    expect(task.evidence?.review?.pass).toBe(false);
    expect(task.evidence?.criteria[0]).toMatchObject({ met: false, proof: "Thiếu cờ --help.", fix: "Thêm cờ --help." });
  }
  if (idea === "exhausted") expect(task.evidence?.checks[0]?.detail).toContain("Missing --help flag");
});

it("replays every human change request to work and review in order", async () => {
  const { route } = await approvedPlan("human-history");
  let task = await waitTask(route, "one", "awaiting_approval");
  for (const [index, note] of ["Add --help", "Make --help concise"].entries()) {
    await ok(await call(route + "/tasks/" + task.id + "/request-changes", { note }));
    task = await waitTask(route, "one", "awaiting_approval");
    expect(task.attempts).toBe(index + 2);
  }
  expect(task.evidence?.criteria).toEqual([
    { text: "Chạy kiểm tra thành công.", met: true, proof: "Đã chạy npm test." },
    { text: "Có tài liệu.", met: null }, { text: "Có ví dụ.", met: null },
  ]);
}, 90_000);

it.each([false, true])("retries failed review with the verified commit (manual retry: %s)", async manual => {
  const { route } = await approvedPlan(manual ? "review-retry-manual" : "review-retry");
  const first = await waitTask(route, "one", manual ? "failed" : "awaiting_approval");
  expect(first.runs.filter(run => run.kind === "review")).toHaveLength(2);
  if (manual) await ok(await call(route + "/tasks/" + first.id + "/retry", {}));
  const reviewed = await waitTask(route, "one", "awaiting_approval");
  expect(reviewed.attempts).toBe(1);
  expect(reviewed.runs.filter(run => run.kind === "work")).toHaveLength(1);
  expect(reviewed.verifierRun?.id).toBe(first.verifierRun?.id);
  expect(reviewed.runs.filter(run => run.kind === "review" && run.errorKind === "process")).toHaveLength(manual ? 2 : 1);
});

it("retries invalid plans once and lets the user request another Lead run", async () => {
  const corrected = await approvedPlan("plan-retry");
  await waitTask(corrected.route, "one", "awaiting_approval");
  const { route } = await setup("invalid");
  await vi.waitFor(async () => expect((await detail(route)).feed.some(item => item.text.includes("sau hai lần"))).toBe(true),
    { timeout: 15_000, interval: 150 });
  expect((await detail(route)).phase).toBe("planning");
  expect((await call(route + "/plan/ask-lead", { note: "Use a small plan" })).status).toBe(200);
  await vi.waitFor(async () => expect((await detail(route)).phase).toBe("plan_review"), { timeout: 15_000, interval: 150 });
});

const fake = fileURLToPath(new URL("./fixtures/fake-agent.mjs", import.meta.url));
/** Without Cursor and Antigravity, a task reviewed by Codex has nobody else to go to. */
async function withoutSpareClis(run: () => Promise<void>, keys = ["CURSOR_CLI_PATH", "AGY_CLI_PATH"]) {
  for (const key of keys) vi.stubEnv(key, join(dir, "missing.mjs"));
  try {
    await run();
  } finally {
    for (const key of keys) vi.stubEnv(key, fake);
  }
}

/** A CLI stays held after a handover; wait so the next test starts with every CLI free. */
async function quotaReleased() {
  await vi.waitFor(async () => {
    const { queues } = StatusView.parse(await ok(await call("/status")));
    expect(queues.every(queue => queue.paused === 0)).toBe(true);
  }, { timeout: 10_000, interval: 100 });
}

function reassign(route: string, task: TaskView, cli: string, reviewer: string) {
  return call(route + "/tasks/" + task.id + "/reassign", { cli, reviewer });
}

it("waits for the same CLI and keeps the attempt when nobody can take over", () => withoutSpareClis(async () => {
  const { route } = await approvedPlan("quota");
  const paused = await waitTask(route, "one", "paused");
  expect(paused.runs[0]?.errorKind).toBe("quota");
  const resumed = await waitTask(route, "one", "awaiting_approval");
  expect(resumed).toMatchObject({ cli: "claude", attempts: 1 });
  await quotaReleased();
}));

async function leadRuns(id: string) {
  const rows = await db.db.select({ cli: runs.cli, status: runs.status }).from(runs).where(eq(runs.projectId, id)).orderBy(runs.createdAt);
  return rows.map(run => [run.cli, run.status]);
}

it("hands planning to another CLI when the Lead runs out of quota", async () => {
  const { project, route } = await setup("lead-quota");
  await vi.waitFor(async () => expect((await detail(route)).phase).toBe("plan_review"), { timeout: 20_000, interval: 150 });
  expect((await detail(route)).leadCli).toBe("codex");
  expect(await leadRuns(project.id)).toEqual([["claude", "paused"], ["codex", "succeeded"]]);
  await quotaReleased();
});

it("restarts the same Lead after the quota wait when it is the only CLI", () => withoutSpareClis(async () => {
  const { project, route } = await setup("lead-quota");
  await vi.waitFor(async () => expect((await detail(route)).phase).toBe("plan_review"), { timeout: 20_000, interval: 150 });
  expect((await detail(route)).leadCli).toBe("claude");
  expect(await leadRuns(project.id)).toEqual([["claude", "paused"], ["claude", "succeeded"]]);
}, ["CODEX_CLI_PATH", "CURSOR_CLI_PATH", "AGY_CLI_PATH"]));

it("hands work to another CLI on quota and keeps the worktree and attempt", async () => {
  const { route } = await approvedPlan("handover");
  const task = await waitTask(route, "one", "awaiting_approval");
  expect(task).toMatchObject({ cli: "cursor", reviewer: "codex", attempts: 1 });
  expect(task.runs.filter(run => run.kind === "work").map(run => [run.cli, run.status]))
    .toEqual([["cursor", "succeeded"], ["claude", "paused"]]);
  expect(task.evidence?.files.map(file => file.path)).toContain("partial.txt");
  expect((await detail(route)).feed.some(item => item.text.includes("bàn giao phần thực hiện cho cursor"))).toBe(true);
  await quotaReleased();
  expect((await detail(route)).tasks[0]?.status).toBe("awaiting_approval");
});

it("stores a streamed Antigravity answer as one message", () => withoutSpareClis(async () => {
  const { route } = await approvedPlan("handover");
  const task = await waitTask(route, "one", "awaiting_approval");
  expect(task.cli).toBe("agy");
  const work = task.runs.find(run => run.cli === "agy")!;
  expect(task.events.filter(event => event.runId === work.id).map(event => event.payload))
    .toContainEqual({ type: "message", text: "Đã triển khai xong." });
  await quotaReleased();
}, ["CURSOR_CLI_PATH"]));

it("hands a review to a CLI that never worked on the task", async () => {
  const { route } = await approvedPlan("handover-review");
  const task = await waitTask(route, "one", "awaiting_approval");
  expect(task).toMatchObject({ cli: "claude", reviewer: "cursor", attempts: 1 });
  expect(task.runs.filter(run => run.kind === "review").map(run => run.cli)).toEqual(["cursor", "codex"]);
  await quotaReleased();
});

it("moves a task that is still queued for a CLI without quota", async () => {
  const limits = SettingsView.parse(await ok(await call("/settings"))).concurrency;
  const save = (claude: number) => fetch(api + "/settings/concurrency", { method: "PUT",
    headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ ...limits, claude }) }).then(ok);
  await save(1);
  try {
    const { route } = await approvedPlan("handover-queued");
    await vi.waitFor(async () => {
      const work = (await detail(route)).tasks.map(task => task.runs.filter(run => run.kind === "work").map(run => run.cli));
      expect(work.flat().filter(cli => cli === "claude")).toHaveLength(1);
      expect(work.every(clis => clis.includes("cursor"))).toBe(true);
    }, { timeout: 20_000, interval: 150 });
    await quotaReleased();
  } finally {
    await save(limits.claude);
  }
});

it("resumes a paused task as soon as a person picks another CLI", () => withoutSpareClis(async () => {
  const { route } = await approvedPlan("quota");
  const paused = await waitTask(route, "one", "paused");
  expect((await reassign(route, paused, "cursor", "claude")).status).toBe(409);
  const moved = TaskView.parse(await ok(await reassign(route, paused, "cursor", "codex")));
  expect(moved).toMatchObject({ cli: "cursor", status: "running", attempts: 1 });
  await waitTask(route, "one", "failed");
  await quotaReleased();
}));

it("changes the CLI by hand only while the task is idle and unmerged", async () => {
  const { route } = await approvedPlan("hang");
  const running = await vi.waitFor(async () => {
    const task = (await detail(route)).tasks[0]!;
    expect(task.runs[0]?.status).toBe("running");
    return task;
  }, { timeout: 15_000, interval: 100 });
  expect((await reassign(route, running, "cursor", "codex")).status).toBe(409);
  await ok(await call(route + "/tasks/" + running.id + "/stop", { runId: running.runs[0]!.id }));
  expect((await reassign(route, running, "cursor", "cursor")).status).toBe(400);
  expect((await reassign(route, running, "codex", "claude")).status).toBe(409);
  expect(TaskView.parse(await ok(await reassign(route, running, "cursor", "codex")))).toMatchObject({ cli: "cursor", status: "failed" });
  await ok(await call(route + "/tasks/" + running.id + "/retry", {}));
  const task = await waitTask(route, "one", "awaiting_approval");
  expect(task.runs.find(run => run.kind === "work")?.cli).toBe("cursor");
  await ok(await approve(route, task));
  expect((await reassign(route, task, "agy", "codex")).status).toBe(409);
});

it("stops a fake CLI and its child process", async () => {
  const { route } = await approvedPlan("hang");
  const started = await vi.waitFor(async () => {
    const task = (await detail(route)).tasks[0]!;
    const tool = task.events.map(event => event.payload).find(payload => JSON.stringify(payload).includes("childPid"));
    expect(tool).toBeDefined();
    const child = JSON.parse(JSON.stringify(tool)).payload.input.childPid as number;
    return { task, child };
  }, { timeout: 15_000, interval: 150 });
  const runId = started.task.runs.find(run => run.status === "running")!.id;
  await ok(await call(route + "/tasks/" + started.task.id + "/stop", { runId }));
  expect(await waitTask(route, "one", "failed")).toMatchObject({ status: "failed" });
  if (process.platform === "win32") expect(() => process.kill(started.child, 0)).toThrow(/ESRCH/);
});

it("keeps approval pending when the base is dirty or the merge conflicts", async () => {
  const { route, repoPath } = await approvedPlan("dependent");
  const one = await waitTask(route, "one", "awaiting_approval");
  await writeFile(join(repoPath, "one.txt"), "User change");
  for (let i = 0; i < 2; i++) {
    const response = await approve(route, one);
    expect(response.status).toBe(409);
    expect(ApiErrorResponse.parse(await response.json()).code).toBe("CONFLICT");
    expect((await detail(route)).tasks[0]?.status).toBe("awaiting_approval");
    if (i === 0) {
      await git(repoPath, "add", "one.txt");
      await git(repoPath, "commit", "-m", "test: conflict with task");
    }
  }
  expect(await readFile(join(repoPath, "one.txt"), "utf8")).toBe("User change");
});

async function githubProject(idea: string) {
  const { project, repoPath, route } = await setup(idea);
  const repo = "tester/" + project.id.slice(0, 8);
  await git(repoPath, "config", `url.${join(dir, "remotes").replaceAll("\\", "/")}/.insteadOf`, "https://github.com/");
  const connected = ProjectDetail.parse(await ok(await call(route + "/github", { repo: repo.split("/")[1], create: true })));
  expect(connected.github).toBe(repo);
  await vi.waitFor(async () => expect((await detail(route)).phase).toBe("plan_review"), { timeout: 15_000, interval: 100 });
  await ok(await call(route + "/plan/approve", {}));
  const remoteBase = async () => (await git(join(dir, "remotes", repo + ".git"), "rev-parse", "main")).trim();
  const localBase = async () => (await git(repoPath, "rev-parse", "main")).trim();
  const hub = async () => {
    const { pulls, reviews } = JSON.parse(await readFile(join(dir, "gh.json"), "utf8")) as {
      pulls: { repo: string; number: number; title: string; body: string }[]; reviews: { number: number; body: string }[] };
    const mine = pulls.filter(pull => pull.repo === repo);
    return { pulls: mine, reviews: reviews.filter(review => mine.some(pull => pull.number === review.number)) };
  };
  expect(await remoteBase()).toBe(await localBase());
  return { repo, repoPath, route, remoteBase, localBase, hub };
}

it("opens one pull request per task, posts every review and merges it on approval", async () => {
  const { repo, repoPath, route, remoteBase, localBase, hub } = await githubProject("review");
  const one = await waitTask(route, "one", "awaiting_approval");
  await vi.waitFor(async () => expect((await hub()).reviews).toHaveLength(2), { timeout: 20_000, interval: 200 });
  const { pulls, reviews } = await hub();
  expect(pulls).toHaveLength(1);
  expect(pulls[0]!.title).toContain("one");
  expect(pulls[0]!.body).toContain(one.acceptanceCriteria[0]);
  expect(reviews.map(review => review.body.split("\n")[0])).toEqual(["## ❌ Chưa đạt (codex review)", "## ✅ Đạt (codex review)"]);

  // Someone else moved the base on this machine only: nothing may be merged until both sides agree.
  await git(repoPath, "commit", "--allow-empty", "-m", "test: local only");
  expect((await approve(route, one)).status).toBe(409);
  await git(repoPath, "reset", "--hard", "HEAD~1");

  await writeFile(join(dir, "offline"), "");
  const refused = await approve(route, one);
  expect(refused.status).toBe(409);
  expect(ApiErrorResponse.parse(await refused.json()).message).toContain("GitHub");
  await rm(join(dir, "offline"));

  const merged = TaskView.parse(await ok(await approve(route, one)));
  expect(merged).toMatchObject({ status: "done", pr: { number: pulls[0]!.number, state: "merged", url: `https://github.com/${repo}/pull/${pulls[0]!.number}` } });
  expect(await remoteBase()).toBe(merged.mergedSha);
  expect(await localBase()).toBe(merged.mergedSha);
});

it("finishes a task whose pull request was merged on GitHub", async () => {
  const { repo, route, remoteBase, localBase, hub } = await githubProject("plan");
  await waitTask(route, "one", "awaiting_approval");
  await vi.waitFor(async () => expect((await hub()).reviews).toHaveLength(1), { timeout: 20_000, interval: 200 });
  const number = (await hub()).pulls[0]!.number;
  const gh = (method: string, path: string, input?: object) => JSON.parse(execFileSync(process.execPath,
    [join(dir, "gh.mjs"), "api", "--method", method, `repos/${repo}/pulls/${number}${path}`, ...(input ? ["--input", "-"] : [])],
    { input: JSON.stringify(input ?? {}), encoding: "utf8" }));
  gh("PUT", "/merge", { sha: gh("GET", "").head.sha });
  const one = await waitTask(route, "one", "done");
  expect(one.pr?.state).toBe("merged");
  expect(await localBase()).toBe(await remoteBase());
});

it("recovers a run whose result was never stored, without a restart", async () => {
  const { route, project } = await approvedPlan("dependent");
  const one = await waitTask(route, "one", "awaiting_approval");
  const lostId = randomUUID();
  await db.db.transaction(async tx => {
    await tx.insert(runs).values({ id: lostId, projectId: project.id, taskId: one.id, kind: "work", cli: "claude", status: "running" });
    await tx.update(tasks).set({ status: "running" }).where(eq(tasks.id, one.id));
  });
  const recovered = await waitTask(route, "one", "awaiting_approval");
  expect(recovered.runs.find(item => item.id === lostId)?.errorKind).toBe("interrupted");
});

it("recovers a persisted orphan run on boot and retains the task worktree", async () => {
  const { route, project } = await approvedPlan("dependent");
  const one = await waitTask(route, "one", "awaiting_approval");
  const workspace = join(dir, "worktrees", one.id);
  await app.close();
  await writeFile(join(workspace, "retained.txt"), "Work kept");
  const orphanId = randomUUID();
  const logPath = join(dir, "logs", orphanId + ".ndjson");
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"],
    { stdio: "ignore", detached: process.platform !== "win32", windowsHide: true });
  await once(child, "spawn");
  try {
    const started = await processIdentity(child.pid!);
    if (started) await writeFile(logPath + ".pid", JSON.stringify({ pid: child.pid, started }));
    await db.db.insert(runs).values({ id: orphanId, projectId: project.id, taskId: one.id, kind: "work", cli: "claude",
      status: "running", sessionId: "recovered", logPath, pid: child.pid });
    await db.db.update(tasks).set({ status: "running" }).where(eq(tasks.id, one.id));
    await start();
    const recovered = await waitTask(route, "one", "awaiting_approval");
    expect(recovered.attempts).toBe(1);
    expect(recovered.runs.find(item => item.id === orphanId)?.errorKind).toBe("interrupted");
    expect(await readFile(join(workspace, "retained.txt"), "utf8")).toBe("Work kept");
    if (process.platform === "win32" || process.platform === "linux") {
      expect(started).toBeDefined();
      expect(await processIdentity(child.pid!)).toBeUndefined();
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) killProcessTree(child.pid!);
  }
});
