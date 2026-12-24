import type { AgentEvent, CliKind, RoleConfig } from "@agent-team/shared";

export interface RunRequest {
  cwd: string;
  prompt: string;
  sessionId?: string;
  allowedTools: RoleConfig["roles"][string]["allowedTools"];
  signal?: AbortSignal;
}

export interface AgentRunner {
  readonly cli: CliKind;
  run(request: RunRequest): AsyncGenerator<AgentEvent, { exitCode: number | null }>;
}
