import type { AgentEvent, CliKind, RoleConfig } from "@agent-team/shared";

export interface RunRequest {
  cwd: string;
  prompt: string;
  sessionId?: string;
  allowedTools: RoleConfig["roles"][string]["allowedTools"];
  signal?: AbortSignal;
  readOnly?: boolean;
  timeoutMs?: number;
  onPid?: (pid: number) => void;
  onOutput?: (stream: "stdout" | "stderr", chunk: Buffer) => void;
}

export type RunErrorKind = "quota" | "permissions" | "timeout" | "stopped" | "process";
export interface RunOutcome {
  exitCode: number | null;
  errorKind?: RunErrorKind;
}

export interface AgentRunner {
  readonly cli: CliKind;
  run(request: RunRequest): AsyncGenerator<AgentEvent, RunOutcome>;
}
