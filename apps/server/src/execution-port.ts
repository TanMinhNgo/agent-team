export const PHASE_EXECUTION = Symbol("PhaseExecutionPort");

import type { projects, tasks } from "./db/schema.js";
import type { Database } from "./runtime.js";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface PhaseExecutionPort {
  askLead(projectId: string, tx?: Transaction): Promise<void>;
  tasksReady(projectId: string): Promise<void>;
  taskResumed(projectId: string, taskId: string): Promise<void>;
  runStopped(projectId: string, taskId: string, runId: string): Promise<void>;
  merge?(project: typeof projects.$inferSelect, task: typeof tasks.$inferSelect): Promise<string>;
  merged?(project: typeof projects.$inferSelect, task: typeof tasks.$inferSelect): Promise<void>;
}

export const noExecution: PhaseExecutionPort = {
  async askLead() {},
  async tasksReady() {},
  async taskResumed() {},
  async runStopped() {},
};
