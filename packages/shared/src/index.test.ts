import { it, expect } from "vitest";
import { Plan, RoleConfig, TaskSpec, AgentEvent, Result, Review } from "./index.js";

const task = { id: "a", title: "Write tests", role: "dev-be", acceptanceCriteria: ["Pass"], dependsOn: [], maxAttempts: 2 };
it("allows forward references and rejects duplicate IDs", () => {
  const plan = { tasks: [{ ...task, id: "b", dependsOn: ["a"] }, task] };
  expect(Plan.parse(plan)).toEqual(plan);
  expect(Plan.safeParse({ tasks: [task, task] }).success).toBe(false);
  expect(Plan.safeParse({ tasks: [plan.tasks[0]] }).success).toBe(false);
});
it.each([{ dependsOn: ["a"] }, { dependsOn: ["b","b"] }, { maxAttempts: 0 }, { acceptanceCriteria: [" "] }, { id: "../a" }])("rejects %j", change => {
  expect(TaskSpec.safeParse({ ...task, ...change }).success).toBe(false);
});
it("requires independent review", () => {
  const config = (reviewer: string) => ({ roles: { lead: { cli: "claude", reviewer, allowedTools: ["Read"] } } });
  expect(RoleConfig.parse(config("codex"))).toEqual(config("codex"));
  expect(RoleConfig.safeParse(config("claude")).success).toBe(false);
});
it("checks handoffs and event payloads", () => {
  expect(Result.safeParse({ taskId: "a", summary: "OK", changedFiles: [], tests: [] }).success).toBe(true);
  expect(Review.safeParse({ taskId: "a", summary: "OK", verdict: "maybe", findings: [] }).success).toBe(false);
  expect(AgentEvent.safeParse({ type: "rejected", message: "deny" }).success).toBe(false);
});
