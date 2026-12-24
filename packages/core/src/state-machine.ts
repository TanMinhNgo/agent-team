import type { TaskStatus } from "@agent-team/shared";

export interface TaskState {
  status: TaskStatus;
  attempts: number;
  maxAttempts: number;
  pausedFrom?: "running" | "reviewing";
}

const routes = {
  draft: { approve_plan: "ready", approve_blocked: "blocked" },
  blocked: { unblock: "ready" },
  ready: { start: "running" },
  running: { submitted: "verifying", pause: "paused", fail: "failed", recover: "ready" },
  verifying: { verified: "reviewing", verify_failed: "changes_requested", fail: "failed", recover: "verifying" },
  reviewing: { review_passed: "awaiting_approval", request_changes: "changes_requested", pause: "paused", fail: "failed", recover: "reviewing" },
  awaiting_approval: { approve: "done", request_changes: "changes_requested" },
  changes_requested: { start: "running" },
  paused: { resume: "running" },
  done: {},
  failed: { retry: "ready", retry_review: "reviewing" },
} as const satisfies Record<TaskStatus, Record<string, TaskStatus>>;

export type TaskEvent = { [S in TaskStatus]: keyof typeof routes[S] }[TaskStatus];

export function transition(task: TaskState, event: TaskEvent): TaskState {
  const { status, attempts, maxAttempts, pausedFrom, ...rest } = task;
  if (!Number.isSafeInteger(attempts) || attempts < 0 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("Invalid attempt counters");
  }
  const choices: Partial<Record<TaskEvent, TaskStatus>> = routes[status];
  if (!Object.hasOwn(choices, event)) throw new Error(`Invalid transition: ${status} -> ${event}`);
  let next = choices[event]!;
  if (event === "resume") {
    if (pausedFrom !== "running" && pausedFrom !== "reviewing") throw new Error("Missing paused phase");
    next = pausedFrom;
  }
  if ((event === "start" || next === "changes_requested") && attempts >= maxAttempts) next = "failed";
  const result: TaskState = {
    ...rest, status: next, maxAttempts,
    attempts: event === "retry" ? 0 : event === "recover" && status === "running" ? Math.max(0, attempts - 1) :
      attempts + Number(event === "start" && next === "running"),
  };
  if (next === "paused" && (status === "running" || status === "reviewing")) result.pausedFrom = status;
  return result;
}
