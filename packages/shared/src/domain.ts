import { z } from "zod";

export const TaskStatus = z.enum([
  "draft", "ready", "running", "verifying", "reviewing", "awaiting_approval",
  "done", "changes_requested", "blocked", "paused", "failed",
]);
export type TaskStatus = z.infer<typeof TaskStatus>;
export const CliKind = z.enum(["claude", "codex", "cursor", "agy"]);
export type CliKind = z.infer<typeof CliKind>;
export const RunStatus = z.enum(["queued", "running", "succeeded", "failed", "paused"]);
export type RunStatus = z.infer<typeof RunStatus>;

const text = z.string().trim().min(1);
const id = text.regex(/^[A-Za-z0-9_-]+$/);
export const TaskSpec = z.object({
  id, title: text, role: text,
  acceptanceCriteria: z.array(text).min(1),
  dependsOn: z.array(id),
  maxAttempts: z.int().positive(),
}).superRefine((task, ctx) => {
  const seen = new Set<string>();
  task.dependsOn.forEach((dep, i) => {
    if (dep === task.id || seen.has(dep)) {
      ctx.addIssue({ code: "custom", path: ["dependsOn", i], message: "Self or duplicate dependency" });
    }
    seen.add(dep);
  });
});
export type TaskSpec = z.infer<typeof TaskSpec>;

export const Plan = z.object({ tasks: z.array(TaskSpec).min(1) }).superRefine(({ tasks }, ctx) => {
  const ids = new Set<string>();
  tasks.forEach(({ id }, i) => {
    if (ids.has(id)) ctx.addIssue({ code: "custom", path: ["tasks", i, "id"], message: "Duplicate task ID" });
    ids.add(id);
  });
  tasks.forEach(({ dependsOn }, i) => dependsOn.forEach((dep, j) => {
    if (!ids.has(dep)) ctx.addIssue({
      code: "custom", path: ["tasks", i, "dependsOn", j], message: "Unknown dependency: " + dep,
    });
  }));
});
export type Plan = z.infer<typeof Plan>;

export const Result = z.object({
  taskId: id, summary: text, changedFiles: z.array(text), tests: z.array(text),
});
export type Result = z.infer<typeof Result>;
export const Review = z.object({
  taskId: id, verdict: z.enum(["approved", "changes_requested"]), summary: text, findings: z.array(text),
  criteria: z.array(z.object({ index: z.int().nonnegative(), met: z.boolean().optional(), proof: z.string().trim().max(1000).optional(),
    fix: z.string().trim().max(1000).optional() }))
    .max(50).refine(items => new Set(items.map(item => item.index)).size === items.length, "Duplicate criterion index").optional(),
});
export type Review = z.infer<typeof Review>;

export const AgentEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("session"), sessionId: text }),
  z.object({ type: z.literal("message"), text: z.string() }),
  z.object({ type: z.literal("tool"), name: text, payload: z.json() }),
  z.object({ type: z.literal("result"), payload: z.json() }),
  z.object({ type: z.literal("rejected"), reason: text }),
  z.object({ type: z.literal("raw"), line: z.string() }),
  z.object({ type: z.literal("error"), message: text }),
]);
export type AgentEvent = z.infer<typeof AgentEvent>;

const role = z.object({
  cli: CliKind, reviewer: CliKind, allowedTools: z.array(text),
}).refine(r => r.cli !== r.reviewer, { path: ["reviewer"], message: "A CLI cannot review its own work" });
export const RoleConfig = z.object({
  roles: z.record(text, role).refine(roles => Object.keys(roles).length > 0),
});
export type RoleConfig = z.infer<typeof RoleConfig>;
