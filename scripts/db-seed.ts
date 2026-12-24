import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CliKind, TaskEvidence, TaskStatus } from "@agent-team/shared";
import { z } from "zod";
import { activity, events, projects, runs, taskDeps, tasks } from "../apps/server/src/db/schema.js";
import { database, loadEnv, rootPath, RuntimeEnv } from "../apps/server/src/runtime.js";

const Fixture = z.array(z.object({
  id: z.enum(["bookshop", "notes"]), name: z.string(), idea: z.string(), base: z.string(),
  phase: z.enum(["running", "plan_review"]), leadNotes: z.array(z.string()),
  feed: z.array(z.object({
    t: z.string(), task: z.string(), text: z.string(), tone: z.enum(["green", "amber", "red", "blue"]),
  })),
  tasks: z.array(TaskEvidence.extend({
    id: z.string(), title: z.string(), goal: z.string(), role: z.string(), cli: CliKind, reviewer: CliKind,
    status: TaskStatus, attempts: z.int(), maxAttempts: z.int(), dependsOn: z.array(z.string()),
    note: z.string().optional(), branch: z.string().optional(), mergedSha: z.string().optional(),
    session: z.string().optional(),
    runs: z.array(z.object({
      kind: z.enum(["work", "review"]), cli: CliKind, attempt: z.int(), startedAt: z.string(),
      status: z.enum(["ok", "failed", "running", "paused"]), took: z.string(),
    })),
    events: z.array(z.object({ t: z.string(), kind: z.string(), text: z.string() })),
  })),
}));

const demoIds = {
  bookshop: "d1e0b000-9a51-441b-b351-000000000001",
  notes: "d1e0b000-9a51-441b-b351-000000000002",
};
function sampleTime(time: string) {
  const [hours, minutes, seconds = 0] = time.split(":").map(Number);
  return new Date(Date.UTC(2025, 0, 15, hours, minutes, seconds));
}

loadEnv();
const env = RuntimeEnv.parse(process.env);
const url = new URL(env.DATABASE_URL);
if ((process.env.NODE_ENV && process.env.NODE_ENV !== "development") ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/agent_team" || url.search) {
  throw Error("Demo seed requires the local development database agent_team");
}
const fixtures = Fixture.parse(JSON.parse(await readFile(new URL("./demo-projects.json", import.meta.url), "utf8")));
const { pool, db } = database(url.href);
try {
  const check = await pool.query("select current_database() as name");
  if (check.rows[0]?.name !== "agent_team") throw Error("Unsafe development database");
  const inserted = await db.transaction(async tx => {
    let count = 0;
    for (const fixture of fixtures) {
      const id = demoIds[fixture.id];
      const [project] = await tx.insert(projects).values({
        id, name: fixture.name, idea: fixture.idea, phase: fixture.phase, baseBranch: fixture.base,
        repoPath: join(rootPath, ".agent-team-demo", fixture.id), repoMode: "new",
        leadNotes: fixture.leadNotes, createdAt: sampleTime(fixture.id === "bookshop" ? "09:10" : "10:12"),
      }).onConflictDoNothing({ target: projects.id }).returning();
      if (!project) continue;
      count++;
      const members = await tx.insert(tasks).values(fixture.tasks.map(task => ({
        projectId: id, specId: task.id, title: task.title, goal: task.goal, role: task.role,
        cli: task.cli, reviewer: task.cli === task.reviewer ? "claude" as const : task.reviewer,
        acceptanceCriteria: task.criteria.map(criterion => criterion.text),
        status: task.status, attempts: task.attempts, maxAttempts: task.maxAttempts,
        pausedFrom: task.status === "paused" ? "running" as const : null,
        note: task.note, branch: task.branch, mergedSha: task.mergedSha,
        evidence: { criteria: task.criteria, checks: task.checks, files: task.files, review: task.review },
        createdAt: project.createdAt,
      }))).returning({ id: tasks.id, specId: tasks.specId });
      const taskIds = new Map(members.map(member => [member.specId, member.id]));
      const edges = fixture.tasks.flatMap(task => task.dependsOn.map(dep => ({
        projectId: id, taskId: taskIds.get(task.id)!, dependsOnId: taskIds.get(dep)!,
      })));
      if (edges.length) await tx.insert(taskDeps).values(edges);
      if (fixture.feed.length) await tx.insert(activity).values(fixture.feed.map(entry => ({
        projectId: id, taskId: taskIds.get(entry.task) ?? null, text: entry.text, tone: entry.tone, ts: sampleTime(entry.t),
      })));
      for (const task of fixture.tasks) {
        let latestWorkRun: string | undefined;
        for (const run of task.runs) {
          const started = sampleTime(run.startedAt);
          const durationMinutes = Number.parseInt(run.took, 10);
          const [saved] = await tx.insert(runs).values({
            taskId: taskIds.get(task.id)!, cli: run.cli, kind: run.kind, attempt: run.attempt,
            status: run.status === "ok" ? "succeeded" : run.status,
            sessionId: run.kind === "work" ? task.session : undefined,
            createdAt: started,
            finishedAt: run.status === "ok" || run.status === "failed"
              ? new Date(started.getTime() + durationMinutes * 60_000) : null,
          }).returning({ id: runs.id });
          if (run.kind === "work") latestWorkRun = saved!.id;
        }
        if (latestWorkRun && task.events.length) await tx.insert(events).values(task.events.map(entry => ({
          runId: latestWorkRun!, ts: sampleTime(entry.t), payload: { kind: entry.kind, text: entry.text },
        })));
      }
    }
    return count;
  });
  console.log("Inserted " + inserted + " demo project(s).");
} finally {
  await pool.end();
}
