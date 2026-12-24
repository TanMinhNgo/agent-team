import { expect, it } from "vitest";
import { transition, type TaskState, type TaskEvent } from "./state-machine.js";
const ready: TaskState = { status: "ready", attempts: 0, maxAttempts: 2 };
const run = (...events: TaskEvent[]) => events.reduce<TaskState>(transition, ready);

it("can retry review of a verified candidate without consuming a work attempt", () => {
  const failed = run("start", "submitted", "verified", "fail");
  expect(transition(failed, "retry_review")).toEqual({ ...failed, status: "reviewing" });
  expect(() => transition(ready, "retry_review")).toThrow();
});

it("requires plan approval, dependencies, verification, QA and human approval", () => {
  const draft = { ...ready, status: "draft" } as const;
  expect(transition(draft, "approve_plan")).toEqual(ready);
  expect(transition(transition(draft, "approve_blocked"), "unblock")).toEqual(ready);
  expect(run("start", "submitted", "verified", "review_passed", "approve")).toEqual({
    ...ready, status: "done", attempts: 1,
  });
  expect(ready.attempts).toBe(0);
});
it("counts new attempts and fails when no retry remains", () => {
  expect(run("start", "submitted", "verify_failed").status).toBe("changes_requested");
  expect(run("start", "submitted", "verify_failed", "start", "submitted", "verified", "request_changes"))
    .toEqual({ ...ready, attempts: 2, status: "failed" });
  expect(transition({ ...ready, attempts: 2 }, "start").status).toBe("failed");
});
it("resumes the same phase and attempt after quota exhaustion", () => {
  expect(run("start", "pause", "resume")).toEqual(run("start"));
  expect(run("start", "submitted", "verified", "pause", "resume")).toEqual(run("start", "submitted", "verified"));
});

it("recovers interrupted work without exhausting an attempt and restarts later phases in place", () => {
  expect(run("start", "recover")).toEqual(ready);
  expect(run("start", "submitted", "recover")).toEqual(run("start", "submitted"));
  expect(run("start", "submitted", "verified", "recover")).toEqual(run("start", "submitted", "verified"));
  expect(() => transition(ready, "recover")).toThrow();
});
it.each(["draft","blocked","running","verifying","reviewing","awaiting_approval","paused","done","failed"] as const)(
  "rejects start from %s", status => expect(() => transition({ ...ready, status }, "start")).toThrow()
);
it("rejects skipped gates and invalid counters", () => {
  expect(() => run("approve")).toThrow();
  expect(() => run("start", "verified")).toThrow();
  expect(() => run("start", "submitted", "verified", "approve")).toThrow();
  expect(() => transition({ ...ready, attempts: -1 }, "start")).toThrow();
});

it("resets attempts when a human retries a failed task", () => {
  expect(transition({ ...ready, status: "failed", attempts: 2 }, "retry")).toEqual(ready);
  expect(() => transition(ready, "retry")).toThrow("Invalid transition");
});
