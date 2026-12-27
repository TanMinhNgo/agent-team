import { expect, it } from "vitest";
import { leadPrompt, parsePlan, parseReview, responseText, reviewPrompt } from "./agent-output.js";

const roles = { dev: { cli: "claude", reviewer: "codex", allowedTools: ["Read"] } } as const;
const config = { dev: { ...roles.dev, allowedTools: ["Read"] } };
const task = { id: "one", title: "Task", goal: "Add feature", role: "dev", cli: "claude", reviewer: "codex",
  maxAttempts: 2, acceptanceCriteria: ["Build passes"], dependsOn: [] };

it("validates fenced plans and rejects roles or dependencies that cannot execute", () => {
  expect(parsePlan("```json\n" + JSON.stringify({ tasks: [task] }) + "\n```", config).tasks[0]).toEqual(task);
  expect(() => parsePlan(JSON.stringify({ tasks: [{ ...task, role: "other" }] }), config)).toThrow("unknown role");
  expect(() => parsePlan(JSON.stringify({ tasks: [
    { ...task, dependsOn: ["two"] }, { ...task, id: "two", dependsOn: ["one"] },
  ] }), config)).toThrow("cycle");
});

it("accepts only a valid verdict for the requested task", () => {
  expect(parseReview('{"taskId":"one","verdict":"approved","summary":"Ready","findings":[]}', "one").verdict).toBe("approved");
  expect(() => parseReview("approved", "one")).toThrow();
  expect(() => parseReview('{"taskId":"two","verdict":"approved","summary":"Ready","findings":[]}', "one")).toThrow();
  expect(responseText({ type: "result", payload: { result: "answer" } })).toBe("answer");
});

it("includes constraints, schema, and review evidence in prompts", () => {
  const lead = leadPrompt({ idea: "Idea", constraints: ["constraint"], limits: { maxParallelTasks: 2 } }, config, "rules", "README");
  expect(lead).toContain("maxParallelTasks");
  expect(lead).toContain("acceptanceCriteria");
  const review = reviewPrompt({ specId: task.id, ...task }, "+change", "rules", [], [{ name: "install", ok: true, detail: "npm ci: OK" }]);
  expect(review).toContain("+change");
  expect(review).toContain('{"name":"install","ok":true,"detail":"npm ci: OK"}');
  expect(review).toContain(process.version);
  expect(parseReview('{"taskId":"one","verdict":"changes_requested","summary":"No","findings":[],"criteria":[{"index":0,"met":false,"fix":"Add a test"}]}', "one")
    .criteria?.[0]?.fix).toBe("Add a test");
});
