import type { AgentEvent, CliKind, RoleConfig } from "@agent-team/shared";

export interface RunRequest {
  cwd: string;
  prompt: string;
  sessionId?: string;
  role?: string;
  allowedTools: RoleConfig["roles"][string]["allowedTools"];
  signal?: AbortSignal;
  readOnly?: boolean;
  timeoutMs?: number;
  agyProfileDir?: string;
  /** Extra variables for the child process, on top of the platform allowlist. */
  env?: Record<string, string>;
  onPid?: (pid: number) => void;
  onOutput?: (stream: "stdout" | "stderr", chunk: Buffer) => void;
}

export const WORK_TIMEOUT_MS = 30 * 60_000;
export const READ_TIMEOUT_MS = 10 * 60_000;

export type RunErrorKind = "quota" | "permissions" | "timeout" | "stopped" | "process";
export interface RunOutcome {
  exitCode: number | null;
  errorKind?: RunErrorKind;
}

export interface AgentRunner {
  readonly cli: CliKind;
  run(request: RunRequest): AsyncGenerator<AgentEvent, RunOutcome>;
}
