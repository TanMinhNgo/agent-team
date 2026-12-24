import { CliKind, RunStatus, TaskStatus } from "@agent-team/shared";
import { sql } from "drizzle-orm";
import {
  check, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey,
  text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";

export const taskStatus = pgEnum("task_status", TaskStatus.enum);
export const runStatus = pgEnum("run_status", RunStatus.enum);
export const cliKind = pgEnum("cli_kind", CliKind.enum);
const id = () => uuid("id").defaultRandom().primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const projects = pgTable("projects", {
  id: id(),
  name: text("name").notNull(),
  repoPath: text("repo_path").notNull(),
  idea: text("idea").notNull(),
  createdAt: createdAt(),
});

export const tasks = pgTable("tasks", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id),
  specId: text("spec_id").notNull(),
  title: text("title").notNull(),
  role: text("role").notNull(),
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
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  cli: cliKind("cli").notNull(),
  sessionId: text("session_id"),
  pid: integer("pid"),
  status: runStatus("status").notNull().default("queued"),
  exitCode: integer("exit_code"),
  logPath: text("log_path"),
  errorKind: text("error_kind"),
  createdAt: createdAt(),
});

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

// A null task identifies the project plan approval.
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
