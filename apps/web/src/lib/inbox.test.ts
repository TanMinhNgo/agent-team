import { describe, expect, it } from "vitest";
import { crew } from "./crew";
import { inbox } from "./inbox";
import type { Project, Task } from "./view";

const task = (id: string, extra: Partial<Task>) => ({ id, uid: `uid-${id}`, title: `Task ${id}`, note: null, runs: [], events: [], status: "done", ...extra }) as unknown as Task;
const project = (extra: Partial<Project>) => ({ id: "p", name: "Shop", phase: "running", leadCli: "claude", feed: [], tasks: [], ...extra }) as unknown as Project;

describe("inbox", () => {
  it("collects only what waits for a person, merges first", () => {
    const items = inbox([
      project({ tasks: [task("a", { status: "failed", note: "Test đỏ" }), task("b", { status: "running" }), task("c", { status: "awaiting_approval", note: "cũ" })] }),
      project({ id: "q", phase: "plan_review" }),
      project({ id: "r", phase: "planning", feed: [{ id: "1", ts: "", taskId: null, text: "Hết quota", tone: "amber" }] }),
      project({ id: "s", phase: "planning" }),
    ]);
    expect(items.map((i) => i.kind)).toEqual(["approve", "plan", "lead", "failed"]);
    expect(items[0]!.why).toContain("Duyệt để merge");
    expect(items[3]!.why).toBe("Test đỏ");
  });
});

describe("crew", () => {
  it("shows each CLI's current job, else quota, else idle", () => {
    const run = (cli: string, kind: string, status = "running") => ({ cli, kind, status }) as unknown as Task["runs"][number];
    const members = crew([project({
      phase: "running", tasks: [task("a", { status: "running", runs: [run("codex", "review", "succeeded"), run("claude", "work")] }), task("b", { status: "verifying" })],
    })], [{ cli: "codex", capacity: 2, running: 0, waiting: 0, paused: 1 }]);
    expect(members.map((m) => [m.kind, m.state])).toEqual([["claude", "coding"], ["codex", "paused"], ["cursor", "idle"], ["agy", "idle"], ["verify", "coding"]]);
  });
});
