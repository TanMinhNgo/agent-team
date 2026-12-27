import { z } from "zod";
import { CliKind, RoleConfig, RunStatus, TaskSpec, TaskStatus } from "./domain.js";

const text = z.string().trim().min(1);
const timestamp = z.iso.datetime();
const uid = z.uuid();
export const EmptyRequest = z.strictObject({});
export const ProjectParams = z.strictObject({ id: uid });
export const TaskParams = ProjectParams.extend({ taskId: uid });
export const ProjectPhase = z.enum(["planning", "plan_review", "running"]);
export const ProjectLimits = z.strictObject({ maxParallelTasks: z.int().min(1).max(32).default(4) });
/** `repo` is "owner/name", a github.com URL, or a bare name in the signed-in account. `create` makes a private repository. */
export const ConnectGithubRequest = z.strictObject({ repo: text.max(200), create: z.boolean() });
export const CreateProjectRequest = z.strictObject({
  name: text.max(200), idea: text.max(20000), constraints: z.array(text.max(4000)).max(50).default([]),
  repoPath: text.max(4096), repoMode: z.enum(["new", "existing"]),
  baseBranch: text.max(255).default("main"), leadCli: CliKind.default("claude"),
  limits: ProjectLimits.default({ maxParallelTasks: 4 }), github: ConnectGithubRequest.optional(),
});
export const ProjectSummary = CreateProjectRequest.extend({
  github: z.string().nullable().optional(),
  id: uid, phase: ProjectPhase, createdAt: timestamp, counts: z.record(TaskStatus, z.int().nonnegative()),
});
export const ProjectList = z.array(ProjectSummary);

export const EditPlanTaskRequest = z.strictObject({
  role: text.max(100), goal: text.max(20000), cli: CliKind, reviewer: CliKind,
  acceptanceCriteria: z.array(text.max(4000)).min(1).max(50), maxAttempts: z.int().positive().max(100),
}).partial().refine(value => Object.keys(value).length > 0, "Provide at least one field");

export const ApiPlanTask = z.strictObject({
  ...TaskSpec.shape,
  role: text.max(100), goal: text.max(20000), cli: CliKind, reviewer: CliKind,
  acceptanceCriteria: z.array(text.max(4000)).min(1).max(50), maxAttempts: z.int().positive().max(100),
  id: TaskSpec.shape.id.max(100), title: text.max(200), dependsOn: z.array(TaskSpec.shape.id.max(100)).max(200),
}).refine(task => task.cli !== task.reviewer, { path: ["reviewer"], message: "A CLI cannot review its own work" });
export const SubmitPlanRequest = z.strictObject({
  tasks: z.array(ApiPlanTask).min(1).max(200), leadNotes: z.array(text.max(4000)).max(50).default([]),
});
export const ProjectPlan = SubmitPlanRequest.extend({ projectId: uid, phase: ProjectPhase });

export const RunView = z.object({
  id: uid, cli: CliKind, kind: z.enum(["work", "review"]), status: RunStatus, attempt: z.int().positive(),
  startedAt: timestamp, finishedAt: timestamp.nullable(), sessionId: z.string().nullable(),
  exitCode: z.int().nullable(), errorKind: z.string().nullable(),
});
export const RunEventView = z.object({ id: uid, runId: uid, ts: timestamp, payload: z.json() });
export const RunParams = z.strictObject({ runId: uid });
/** Fresh tokens only (cache reads excluded); `costUsd` is null unless the CLI reports it. */
export const RunUsage = z.object({ input: z.int().nonnegative(), output: z.int().nonnegative(), costUsd: z.number().nonnegative().nullable() });
export const RunSummary = RunView.extend({
  kind: z.enum(["work", "review", "verify", "lead"]), projectId: uid, projectName: text,
  task: z.object({ id: uid, specId: text, title: text }).nullable(), usage: RunUsage.nullable(),
});
export const RunList = z.array(RunSummary);
export const RunEventList = z.array(RunEventView);
export const TaskEvidence = z.object({
  criteria: z.array(z.object({ text, met: z.boolean().nullable(), proof: z.string().optional(), fix: z.string().optional() })),
  checks: z.array(z.object({ name: z.enum(["install", "test", "lint", "build"]), ok: z.boolean(), detail: z.string() })),
  files: z.array(z.object({
    path: text, add: z.int().nonnegative(), del: z.int().nonnegative(),
    lines: z.array(z.object({
      kind: z.enum(["+", "-", " ", "@"]), a: z.int().optional(), b: z.int().optional(), code: z.string(),
    })).optional(),
  })),
  review: z.object({
    pass: z.boolean(), comments: z.array(z.object({ where: z.string(), text, blocking: z.boolean() })),
  }).optional(),
});
export const TaskView = z.object({
  id: uid, specId: text, title: text, goal: z.string(), role: text, cli: CliKind, reviewer: CliKind,
  status: TaskStatus, dependsOn: z.array(uid), attempts: z.int().nonnegative(), maxAttempts: z.int().positive(),
  acceptanceCriteria: z.array(text), note: z.string().nullable(), branch: z.string().nullable(),
  mergedSha: z.string().nullable(), runs: z.array(RunView), events: z.array(RunEventView),
  verifierRun: RunView.omit({ kind: true }).optional(),
  evidence: TaskEvidence.nullable(),
  pr: z.object({ number: z.int().positive(), url: z.url(), state: z.enum(["open", "closed", "merged"]) }).nullable().optional(),
  prError: z.string().nullable().optional(),
});
export const ActivityItem = z.object({
  id: uid, ts: timestamp, taskId: uid.nullable(), text, tone: z.enum(["green", "amber", "red", "blue"]),
});
export const ProjectDetail = ProjectSummary.extend({
  leadNotes: z.array(z.string()), tasks: z.array(TaskView), feed: z.array(ActivityItem),
});
export const RequestChangesRequest = z.strictObject({ note: text.max(4000) });
export const AskLeadRequest = RequestChangesRequest.partial();
export const CliConcurrency = z.record(CliKind, z.int().min(1).max(32));
export const SettingsRoles = z.strictObject(RoleConfig.shape);
export const RuleParams = z.strictObject({ layer: z.enum(["global", "role", "project"]) });
export const RuleContent = z.strictObject({ content: z.string().max(50000) });
export const SettingsView = SettingsRoles.extend({
  concurrency: CliConcurrency, rules: z.record(RuleParams.shape.layer, RuleContent.shape.content),
});
export const StatusView = z.object({
  postgres: z.enum(["up", "down"]), redis: z.enum(["up", "down"]),
  queues: z.array(z.object({
    cli: z.enum([...CliKind.options, "verify"]), capacity: z.int().positive(),
    running: z.int().nonnegative(), waiting: z.int().nonnegative(), paused: z.int().nonnegative(),
  })),
});
export const ApiErrorCode = z.enum([
  "BAD_HOST", "BAD_ORIGIN", "VALIDATION_ERROR", "INVALID_REPO_PATH", "INVALID_PLAN",
  "NOT_FOUND", "CONFLICT", "BODY_TOO_LARGE", "INTERNAL_ERROR",
]);
export const ApiErrorResponse = z.object({
  code: ApiErrorCode, message: text,
  issues: z.array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() })).optional(),
});
export const ProjectStreamMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("connected"), projectId: uid }),
  z.object({ type: z.literal("heartbeat"), ts: timestamp }),
  z.object({ type: z.literal("project.updated"), projectId: uid }),
  z.object({ type: z.literal("task.updated"), projectId: uid, taskId: uid }),
]);

export type EmptyRequest = z.infer<typeof EmptyRequest>;
export type ProjectParams = z.infer<typeof ProjectParams>;
export type TaskParams = z.infer<typeof TaskParams>;
export type ProjectPhase = z.infer<typeof ProjectPhase>;
export type ProjectLimits = z.infer<typeof ProjectLimits>;
export type ConnectGithubRequest = z.infer<typeof ConnectGithubRequest>;
export type CreateProjectRequest = z.infer<typeof CreateProjectRequest>;
export type ProjectSummary = z.infer<typeof ProjectSummary>;
export type ProjectList = z.infer<typeof ProjectList>;
export type EditPlanTaskRequest = z.infer<typeof EditPlanTaskRequest>;
export type ApiPlanTask = z.infer<typeof ApiPlanTask>;
export type SubmitPlanRequest = z.infer<typeof SubmitPlanRequest>;
export type ProjectPlan = z.infer<typeof ProjectPlan>;
export type RunView = z.infer<typeof RunView>;
export type RunEventView = z.infer<typeof RunEventView>;
export type RunUsage = z.infer<typeof RunUsage>;
export type RunSummary = z.infer<typeof RunSummary>;
export type TaskEvidence = z.infer<typeof TaskEvidence>;
export type TaskView = z.infer<typeof TaskView>;
export type ActivityItem = z.infer<typeof ActivityItem>;
export type ProjectDetail = z.infer<typeof ProjectDetail>;
export type RequestChangesRequest = z.infer<typeof RequestChangesRequest>;
export type AskLeadRequest = z.infer<typeof AskLeadRequest>;
export type CliConcurrency = z.infer<typeof CliConcurrency>;
export type SettingsRoles = z.infer<typeof SettingsRoles>;
export type RuleParams = z.infer<typeof RuleParams>;
export type RuleContent = z.infer<typeof RuleContent>;
export type SettingsView = z.infer<typeof SettingsView>;
export type StatusView = z.infer<typeof StatusView>;
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponse>;
export type ProjectStreamMessage = z.infer<typeof ProjectStreamMessage>;

export const StopRunRequest = z.strictObject({ runId: uid });
export type StopRunRequest = z.infer<typeof StopRunRequest>;

export const ReassignTaskRequest = z.strictObject({ cli: CliKind, reviewer: CliKind })
  .refine(task => task.cli !== task.reviewer, { path: ["reviewer"], message: "A CLI cannot review its own work" });
export type ReassignTaskRequest = z.infer<typeof ReassignTaskRequest>;
