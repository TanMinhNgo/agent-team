import { lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import type { AgentEvent, CliKind } from "@agent-team/shared";
import type { AgentRunner, RunErrorKind, RunOutcome, RunRequest } from "./agent-runner.js";
import { permissionArgs, UnsupportedPermissions } from "./permissions.js";
import { runCliProcess, runCliPty } from "./process-runner.js";
import { StreamParser } from "./stream-parser.js";

const windows = process.platform === "win32";
const binaries = { claude: "claude", codex: "codex", cursor: "agent", agy: "agy" };
const platformKeys = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH",
  "LANG", "LC_ALL", "SHELL", "TERM", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA",
]);

export function childEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source).filter(([key]) => platformKeys.has(key.toUpperCase())));
}

function invocation(cli: CliKind, env: NodeJS.ProcessEnv): [string, ...string[]] {
  const variable = cli.toUpperCase() + "_CLI_PATH";
  const configured = process.env[variable];
  const bin = binaries[cli] + (windows ? cli === "cursor" ? ".ps1" : ".exe" : "");
  // Search absolute PATH entries only so the target repository cannot shadow the executable.
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1];
  const exists = (file: string) => {
    const entry = lstatSync(file, { throwIfNoEntry: false });
    return entry?.isFile() || entry?.isSymbolicLink();
  };
  const file = configured || path?.split(delimiter).filter(isAbsolute).map(dir => join(dir, bin)).find(exists);
  if (!file || !isAbsolute(file) || !exists(file)) {
    throw new Error("Không tìm thấy CLI " + cli + ". Hãy đặt " + variable + " hoặc thêm CLI vào PATH.");
  }
  if (/\.[cm]?js$/i.test(file)) return [process.execPath, file];
  if (windows && /\.ps1$/i.test(file)) {
    return [join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file];
  }
  return [file];
}

export function cliArgs(cli: CliKind, request: RunRequest) {
  const { sessionId } = request;
  if (sessionId && (!/^[\w.-]{1,200}$/.test(sessionId) || sessionId.startsWith("-"))) throw Error("Invalid CLI session ID");
  const policy = permissionArgs(cli, request.allowedTools, request.readOnly ?? false);
  const stream = ["--output-format", "stream-json"];
  switch (cli) {
    case "claude":
      return ["-p", ...stream, "--verbose", ...policy, ...(sessionId ? ["--resume", sessionId] : [])];
    case "codex":
      return ["exec", "--ignore-user-config", "--json", "-c", 'windows.sandbox="elevated"', ...policy,
        ...(sessionId ? ["resume", sessionId] : []), "-"];
    case "cursor":
      return ["-p", ...stream, ...policy, ...(sessionId ? ["--resume", sessionId] : [])];
    case "agy":
      return [...stream, "--input-format", "stream-json", "--no-server", "--disable-slash-commands",
        ...policy, ...(sessionId ? ["--conversation", sessionId] : [])];
  }
}

const quota = /quota (?:exhausted|exceeded)|(?:rate|usage|daily|weekly|session)[ _-]limit(?:[ _-](?:reached|exceeded|error))?|too many requests|hit your limit|resource_exhausted/i;

class CliRunner implements AgentRunner {
  constructor(readonly cli: CliKind) {}

  async *run(request: RunRequest): AsyncGenerator<AgentEvent, RunOutcome> {
    let profile: string | undefined;
    const abort = new AbortController();
    try {
      const args = cliArgs(this.cli, request);
      const env = childEnvironment();
      const [file, ...prefix] = invocation(this.cli, env);
      let input = request.prompt + "\n";
      if (this.cli === "agy") {
        profile = mkdtempSync(join(tmpdir(), "agent-team-agy-"));
        const dir = join(profile, ".gemini", "config");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "mcp_config.json"), '{"mcpServers":{}}');
        for (const key of Object.keys(env)) if (/^(HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(key)) delete env[key];
        Object.assign(env, { HOME: profile, USERPROFILE: profile, APPDATA: profile, LOCALAPPDATA: profile });
        input = JSON.stringify({ event: "user", message: { content: request.prompt } }) + "\n";
      }
      const parser = new StreamParser();
      const pending: AgentEvent[] = [];
      let wake: (() => void) | undefined;
      let completed: RunOutcome | undefined;
      let rejected = false;
      let errorMessage = "";
      const enqueue = (events: AgentEvent[]) => {
        for (const event of events) {
          if (event.type === "rejected") rejected = true;
          if (event.type === "error") errorMessage = event.message;
          if (event.type !== "raw") pending.push(event);
        }
        wake?.();
      };
      const signal = request.signal ? AbortSignal.any([request.signal, abort.signal]) : abort.signal;
      const timeoutMs = request.timeoutMs ?? 300_000;
      const started = Date.now();
      const options: Parameters<typeof runCliProcess>[2] = {
        cwd: request.cwd, env, input, timeoutMs, silenceMs: this.cli === "agy" && windows ? 10_000 : undefined,
        signal, onPid: request.onPid,
        onChunk(stream, chunk) {
          request.onOutput?.(stream, chunk);
          if (stream === "stdout") enqueue(parser.push(chunk));
        },
      };
      const running = runCliProcess(file, [...prefix, ...args], options).then(async result => {
        const remaining = timeoutMs - (Date.now() - started);
        if (this.cli === "agy" && windows && !signal.aborted && !result.error && !result.cleanupFailed &&
          !result.stdout.length && !result.stderr.length && remaining > 0) {
          return runCliPty(file, [...prefix, ...args], { ...options, timeoutMs: remaining });
        }
        return result;
      }).then(result => {
        enqueue(parser.end());
        const stderr = result.stderr.toString();
        let errorKind: RunErrorKind | undefined;
        if (signal.aborted) errorKind = "stopped";
        else if (quota.test(errorMessage) || (!result.outcome || result.outcome === "failure") && quota.test(stderr)) errorKind = "quota";
        else if (rejected || this.cli === "agy" && /tool.*(?:denied|not allowed|requires approval)/i.test(stderr)) errorKind = "permissions";
        else if (result.timedOut) errorKind = "timeout";
        else if (result.error || result.cleanupFailed || errorMessage || result.outcome !== "success" ||
          result.status !== null && result.status !== 0) errorKind = "process";
        completed = { exitCode: result.status, errorKind };
        wake?.();
      }).catch(error => {
        enqueue([{ type: "error", message: String(error) }]);
        completed = { exitCode: null, errorKind: "process" };
        wake?.();
      });
      try {
        while (!completed || pending.length) {
          if (!pending.length) await new Promise<void>(resolve => { wake = resolve; });
          for (const event of pending.splice(0)) yield event;
        }
        return completed;
      } finally {
        abort.abort();
        await running;
      }
    } catch (error) {
      yield { type: "error", message: error instanceof Error ? error.message : String(error) };
      return { exitCode: null, errorKind: error instanceof UnsupportedPermissions ? "permissions" : "process" };
    } finally {
      if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

export const agentRunners: Readonly<Record<CliKind, AgentRunner>> = {
  claude: new CliRunner("claude"), codex: new CliRunner("codex"),
  cursor: new CliRunner("cursor"), agy: new CliRunner("agy"),
};
