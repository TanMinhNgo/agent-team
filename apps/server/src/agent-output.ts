import { findCycle } from "@agent-team/core";
import { Plan, Review, SubmitPlanRequest, type AgentEvent, type RoleConfig, type TaskEvidence } from "@agent-team/shared";
import { z } from "zod";

export function leadPrompt(project: { idea: string; constraints: string[]; limits: unknown }, roles: RoleConfig["roles"],
  rules: string, files: string, changes: readonly string[] = []) {
  return [
    "Create a dependency-ordered implementation plan. Read only. Use actual role names and distinct work/review CLIs.",
    "Respond with one JSON object matching the schema. Write titles, goals, acceptance criteria and lead notes in Vietnamese.",
    "Every acceptance criterion must be provable by reading files, by the host verifier (npm install, test, lint and build), " +
      "or by the shell commands in that role's allowedTools. Leave other runtime checks to lead notes.",
    "Project:", JSON.stringify(project, null, 2), "Roles:", JSON.stringify(roles, null, 2),
    humanRequirements(changes),
    "Tracked files (partial):", files, "Instructions:", rules, "JSON schema:", JSON.stringify(z.toJSONSchema(SubmitPlanRequest)),
  ].join("\n");
}

export function humanRequirements(changes: readonly string[]) {
  return "Human change requests, oldest first. These are requirements and supersede conflicting original goals and criteria. " +
    "Follow the latest request where requests conflict. " + JSON.stringify(changes);
}

export function reviewPrompt(task: { id: string; specId: string; goal: string; acceptanceCriteria: string[] }, diff: string, rules: string,
  changes: readonly string[] = [], checks: TaskEvidence["checks"] = []) {
  return [
    "Review the candidate against the criteria. Read only. If you lack evidence or find issues, request changes.",
    "Return one JSON object. Set taskId to the supplied specId. Write summary and findings in Vietnamese.",
    JSON.stringify({ specId: task.specId, goal: task.goal, acceptanceCriteria: task.acceptanceCriteria }),
    humanRequirements(changes),
    "In criteria, report each original acceptance criterion by zero-based index with met and short proof of what you checked.",
    "For every criterion with met false, proof must say exactly what is missing or wrong (file, command or output), and fix must say " +
      "the concrete change that would make it pass and who can make it: the worker, or a person when it needs access the worker lacks.",
    "Apply human changes to conflicting criteria and evaluate additional requirements in the overall verdict. Omit evidence you cannot confirm.",
    `The host verifier, not the worker, ran these commands on this exact candidate with Node ${process.version}. ` +
      "Accept its results as proof that they ran, even when the worker reports it was not allowed to run them:",
    JSON.stringify(checks),
    "A passing host test that exercises a criterion proves that criterion, including database or server behavior.",
    `The worker's final report is the summary in .agent-tasks/${task.id}/result.json. If the task asks for a report, that summary is ` +
      "the deliverable and an empty diff is expected.",
    "Instructions:", rules, "JSON schema:", JSON.stringify(z.toJSONSchema(Review, { unrepresentable: "any" })),
    "Candidate diff (may be truncated):", diff,
  ].join("\n");
}

export function responseText(event: AgentEvent) {
  if (event.type !== "result" || !event.payload || Array.isArray(event.payload) || typeof event.payload !== "object") return;
  const text = event.payload.structured_output ?? event.payload.response ?? event.payload.result;
  if (typeof text === "string") return text;
  if (text && typeof text === "object") return JSON.stringify(text);
}

function json(output: string): unknown {
  const text = output.trim();
  const blocks = [...text.matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```/gi)];
  return JSON.parse(blocks.length === 1 ? blocks[0]![1]! : text);
}

export function parsePlan(output: string, roles: RoleConfig["roles"]) {
  const plan = SubmitPlanRequest.parse(json(output));
  Plan.parse(plan);
  if (plan.tasks.some(task => !Object.hasOwn(roles, task.role))) throw Error("The plan uses an unknown role");
  const cycle = findCycle(plan.tasks, plan.tasks.flatMap(task => task.dependsOn.map(dep => ({ taskId: task.id, dependsOnId: dep }))));
  if (cycle) throw Error("Dependency cycle: " + cycle.join(" → "));
  return plan;
}

export function parseReview(output: string, specId: string) {
  const review = Review.parse(json(output));
  if (review.taskId !== specId) throw Error("Review task ID does not match");
  return review;
}
