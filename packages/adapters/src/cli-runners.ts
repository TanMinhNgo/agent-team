import { lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, normalize } from "node:path";
import type { AgentEvent, CliKind } from "@agent-team/shared";
import { READ_TIMEOUT_MS, WORK_TIMEOUT_MS, type AgentRunner, type RunErrorKind, type RunOutcome, type RunRequest } from "./agent-runner.js";
import { installCursorPolicy } from "./cursor-policy.js";
import { permissionArgs, shellCommands, UnsupportedPermissions } from "./permissions.js";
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

export function cliInstalled(cli: CliKind) {
  try {
    invocation(cli, childEnvironment());
    return true;
  } catch {
    return false;
  }
}

export function cliArgs(cli: CliKind, request: RunRequest) {
  const { sessionId } = request;
  if (sessionId && (!/^[\w.-]{1,200}$/.test(sessionId) || sessionId.startsWith("-"))) throw Error("Invalid CLI session ID");
  const policy = permissionArgs(cli, request.allowedTools, request.readOnly ?? false, request.role);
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
const agyProfiles = new Set<string>();

class CliRunner implements AgentRunner {
  constructor(readonly cli: CliKind) {}

  async *run(request: RunRequest): AsyncGenerator<AgentEvent, RunOutcome> {
    let profile: string | undefined;
    let restoreCursor: (() => void) | undefined;
    const abort = new AbortController();
    try {
      const args = cliArgs(this.cli, request);
      const env = { ...childEnvironment(), ...request.env };
      const [file, ...prefix] = invocation(this.cli, env);
      const commands = shellCommands(request.allowedTools);
      const prompt = request.readOnly ? request.prompt : request.prompt + "\n\n" +
        "Use file tools to read and write as permitted by your role. " +
        "The only shell commands allowed are " + (commands.length ? commands.map(command => JSON.stringify(command)).join(", ") : "none") + ".";
      let input = prompt + "\n";
      if (this.cli === "cursor") restoreCursor = installCursorPolicy(request);
      if (this.cli === "agy") {
        const configured = request.agyProfileDir ?? process.env.AGY_PROFILE_DIR ??
          join(process.env.AGENT_WORKTREE_ROOT ?? (windows ? "C:\\agw" : join(tmpdir(), "agw")), "agy-profile");
        if (!isAbsolute(configured)) throw Error("AGY_PROFILE_DIR must be an absolute path");
        mkdirSync(configured, { recursive: true, mode: 0o700 });
        const actual = realpathSync(configured);
        const profileKey = (path: string) => windows ? normalize(path).toLowerCase() : normalize(path);
        if (profileKey(actual) === profileKey(realpathSync(homedir()))) throw Error("AGY_PROFILE_DIR must be an isolated directory");
        const key = profileKey(actual);
        if (agyProfiles.has(key)) throw Error("The Antigravity profile already has an active run");
        agyProfiles.add(key);
        profile = key;
        let dir = actual;
        for (const name of [".gemini", "config"]) {
          dir = join(dir, name);
          const entry = lstatSync(dir, { throwIfNoEntry: false });
          if (entry && !entry.isDirectory()) throw Error("Invalid Antigravity profile configuration directory");
          if (!entry) mkdirSync(dir);
        }
        const config = join(dir, "mcp_config.json");
        const entry = lstatSync(config, { throwIfNoEntry: false });
        if (entry && (!entry.isFile() || entry.nlink !== 1)) throw Error("Invalid Antigravity MCP configuration file");
        writeFileSync(config, '{"mcpServers":{}}');
        for (const key of Object.keys(env)) if (/^(HOME|USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH)$/i.test(key)) delete env[key];
        Object.assign(env, { HOME: actual, USERPROFILE: actual, APPDATA: actual, LOCALAPPDATA: actual });
        input = JSON.stringify({ event: "user", message: { content: prompt } }) + "\n";
      }
      const parser = new StreamParser();
      const pending: AgentEvent[] = [];
      let wake: (() => void) | undefined;
      let completed: RunOutcome | undefined;
      let rejected = false;
      let errorMessage = "";
      let quotaReported = false;
      const enqueue = (events: AgentEvent[]) => {
        for (const event of events) {
          if (event.type === "rejected") rejected = true;
          if (event.type === "result") {
            errorMessage = "";
            quotaReported = false;
          }
          if (event.type === "error") {
            errorMessage = event.message;
            quotaReported ||= quota.test(event.message);
          }
          if (event.type !== "raw") pending.push(event);
        }
        wake?.();
      };
      const signal = request.signal ? AbortSignal.any([request.signal, abort.signal]) : abort.signal;
      const timeoutMs = request.timeoutMs ?? (request.readOnly ? READ_TIMEOUT_MS : WORK_TIMEOUT_MS);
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
        else if (rejected || this.cli === "agy" && /tool.*(?:denied|not allowed|requires approval)/i.test(stderr)) errorKind = "permissions";
        else if (result.outcome !== "success" && (quotaReported || quota.test(stderr))) errorKind = "quota";
        else if (result.timedOut) errorKind = "timeout";
        else if (result.error || result.processAlive || errorMessage || result.outcome !== "success" ||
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
      if (profile) agyProfiles.delete(profile);
      if (restoreCursor) {
        try { restoreCursor(); } catch (error) { console.warn("Could not restore Cursor settings", error); }
      }
    }
  }
}

export const agentRunners: Readonly<Record<CliKind, AgentRunner>> = {
  claude: new CliRunner("claude"), codex: new CliRunner("codex"),
  cursor: new CliRunner("cursor"), agy: new CliRunner("agy"),
};
