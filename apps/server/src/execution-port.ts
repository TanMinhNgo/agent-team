export const PHASE_EXECUTION = Symbol("PhaseExecutionPort");

import type { ConnectGithubRequest } from "@agent-team/shared";
import type { projects, tasks } from "./db/schema.js";
import type { Database } from "./runtime.js";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface PhaseExecutionPort {
  askLead(projectId: string, tx?: Transaction): Promise<void>;
  tasksReady(projectId: string): Promise<void>;
  taskResumed(projectId: string, taskId: string): Promise<void>;
  runStopped(projectId: string, taskId: string, runId: string): Promise<void>;
  /** Returns the task columns to store; it must not write the task itself, because the caller holds its row lock. */
  merge?(project: typeof projects.$inferSelect, task: typeof tasks.$inferSelect):
    Promise<Partial<typeof tasks.$inferSelect> & { mergedSha: string }>;
  connectGithub?(project: Pick<typeof projects.$inferSelect, "repoPath" | "repoMode" | "baseBranch">, request: ConnectGithubRequest): Promise<string>;
  merged?(project: typeof projects.$inferSelect, task: typeof tasks.$inferSelect): Promise<void>;
}

export const noExecution: PhaseExecutionPort = {
  async askLead() {},
  async tasksReady() {},
  async taskResumed() {},
  async runStopped() {},
};
