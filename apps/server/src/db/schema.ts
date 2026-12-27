import { CliKind, ProjectPhase, RunStatus, TaskStatus, type ProjectLimits, type TaskEvidence } from "@agent-team/shared";
import { sql } from "drizzle-orm";
import {
  check, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey,
  text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";

export const taskStatus = pgEnum("task_status", TaskStatus.enum);
export const runStatus = pgEnum("run_status", RunStatus.enum);
export const cliKind = pgEnum("cli_kind", CliKind.enum);
export const projectPhase = pgEnum("project_phase", ProjectPhase.enum);
const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const projects = pgTable("projects", {
  id: id(),
  name: text("name").notNull(),
  repoPath: text("repo_path").notNull(),
  idea: text("idea").notNull(),
  phase: projectPhase("phase").notNull().default("planning"),
  repoMode: text("repo_mode", { enum: ["existing", "new"] }).notNull().default("existing"),
  baseBranch: text("base_branch").notNull().default("main"),
  leadCli: cliKind("lead_cli").notNull().default("claude"),
  leadNotes: text("lead_notes").array().notNull().default(sql`ARRAY[]::text[]`),
  constraints: text("constraints").array().notNull().default(sql`ARRAY[]::text[]`),
  github: text("github"),
  limits: jsonb("limits").$type<ProjectLimits>().notNull().default({ maxParallelTasks: 4 }),
  createdAt: createdAt(),
});

export const tasks = pgTable("tasks", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  specId: text("spec_id").notNull(),
  title: text("title").notNull(),
  role: text("role").notNull(),
  goal: text("goal").notNull().default(""),
  cli: cliKind("cli").notNull().default("codex"),
  reviewer: cliKind("reviewer").notNull().default("claude"),
  note: text("note"),
  branch: text("branch"),
  candidateSha: text("candidate_sha"),
  mergedSha: text("merged_sha"),
  prNumber: integer("pr_number"),
  prUrl: text("pr_url"),
  prState: text("pr_state", { enum: ["open", "closed", "merged"] }),
  // The last commit pushed to GitHub and the last review run posted there.
  prSha: text("pr_sha"),
  prReviewRun: uuid("pr_review_run"),
  prError: text("pr_error"),
  evidence: jsonb("evidence").$type<TaskEvidence>(),
  acceptanceCriteria: text("acceptance_criteria").array().notNull(),
  status: taskStatus("status").notNull().default("draft"),
  pausedFrom: taskStatus("paused_from"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull(),
  createdAt: createdAt(),
}, t => [
  unique().on(t.projectId, t.specId),
  unique().on(t.projectId, t.id),
  check("valid_attempts", sql`${t.maxAttempts} > 0 AND ${t.attempts} BETWEEN 0 AND ${t.maxAttempts}`),
  index("tasks_status_project_idx").on(t.status, t.projectId),
]);

export const taskDeps = pgTable("task_deps", {
  projectId: uuid("project_id").notNull(),
  taskId: uuid("task_id").notNull(),
  dependsOnId: uuid("depends_on_id").notNull(),
}, t => [
  primaryKey({ columns: [t.taskId, t.dependsOnId] }),
  check("no_self_dependency", sql`${t.taskId} <> ${t.dependsOnId}`),
  foreignKey({ columns: [t.projectId, t.taskId], foreignColumns: [tasks.projectId, tasks.id] }),
  foreignKey({ columns: [t.projectId, t.dependsOnId], foreignColumns: [tasks.projectId, tasks.id] }),
]);

export const runs = pgTable("runs", {
  id: id(),
  taskId: uuid("task_id").references(() => tasks.id),
  projectId: uuid("project_id").references(() => projects.id),
  cli: cliKind("cli").notNull(),
  sessionId: text("session_id"),
  kind: text("kind", { enum: ["work", "review", "verify", "lead"] }).notNull().default("work"),
  attempt: integer("attempt").notNull().default(1),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  resumeAt: timestamp("resume_at", { withTimezone: true }),
  pid: integer("pid"),
  status: runStatus("status").notNull().default("queued"),
  exitCode: integer("exit_code"),
  logPath: text("log_path"),
  errorKind: text("error_kind"),
  createdAt: createdAt(),
}, r => [
  check("valid_run_scope", sql`(${r.kind} = 'lead' AND ${r.taskId} IS NULL AND ${r.projectId} IS NOT NULL)
    OR (${r.kind} <> 'lead' AND ${r.taskId} IS NOT NULL)`),
  index("runs_execution_status_idx").on(r.status, r.projectId),
]);

export const events = pgTable("events", {
  id: id(),
  runId: uuid("run_id").notNull().references(() => runs.id),
  ts: timestamp("ts", { withTimezone: true }).defaultNow().notNull(),
  payload: jsonb("payload").notNull(),
}, t => [index("events_run_ts_idx").on(t.runId, t.ts)]);

export const artifacts = pgTable("artifacts", {
  id: id(),
  runId: uuid("run_id").notNull().references(() => runs.id),
  kind: text("kind").notNull(),
  path: text("path").notNull(),
  createdAt: createdAt(),
});

// A null task identifies a project-level planning decision.
export const approvals = pgTable("approvals", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  taskId: uuid("task_id"),
  decision: text("decision").notNull(),
  actor: text("actor").notNull(),
  note: text("note"),
  createdAt: createdAt(),
}, t => [
  foreignKey({ columns: [t.projectId, t.taskId], foreignColumns: [tasks.projectId, tasks.id] }),
]);

export const activity = pgTable("activity", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  taskId: uuid("task_id"),
  text: text("text").notNull(),
  tone: text("tone", { enum: ["green", "amber", "red", "blue"] }).notNull(),
  ts: timestamp("ts", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("activity_project_ts_idx").on(t.projectId, t.ts),
  foreignKey({ columns: [t.projectId, t.taskId], foreignColumns: [tasks.projectId, tasks.id] }),
]);
