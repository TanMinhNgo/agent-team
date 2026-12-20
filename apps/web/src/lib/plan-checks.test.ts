import { describe, expect, it } from "vitest";
import { checkPlan } from "./plan-checks";

const task = (id: string, dependsOn: string[] = [], cli = "codex", reviewer = "claude") => ({ id, dependsOn, cli, reviewer, criteria: ["x"] });

describe("checkPlan", () => {
  it("passes a valid plan", () => {
    expect(checkPlan([task("A"), task("B", ["A"])]).every((c) => c.ok)).toBe(true);
  });

  it("flags self-review, unknown deps, cycles and missing criteria", () => {
    const byTitle = (tasks: ReturnType<typeof task>[]) => Object.fromEntries(checkPlan(tasks).map((c) => [c.title, c.ok]));
    expect(byTitle([task("A", [], "cursor", "cursor")])["CLI review khác CLI làm"]).toBe(false);
    expect(byTitle([task("A", ["Z"])])["Phụ thuộc hợp lệ"]).toBe(false);
    expect(byTitle([task("A", ["B"]), task("B", ["A"])])["Phụ thuộc hợp lệ"]).toBe(false);
    expect(byTitle([{ ...task("A"), criteria: [] }])["Có tiêu chí nghiệm thu"]).toBe(false);
  });
});
