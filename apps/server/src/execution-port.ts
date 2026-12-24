export const PHASE_EXECUTION = Symbol("PhaseExecutionPort");

export interface PhaseExecutionPort {
  askLead(projectId: string): Promise<void>;
  tasksReady(projectId: string): Promise<void>;
  taskResumed(projectId: string, taskId: string): Promise<void>;
  runStopped(projectId: string, taskId: string, runId: string): Promise<void>;
}

export const noExecution: PhaseExecutionPort = {
  async askLead() {},
  async tasksReady() {},
  async taskResumed() {},
  async runStopped() {},
};
