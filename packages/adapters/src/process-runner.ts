import { execFile, spawn, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import { promisify } from "node:util";
import { terminalOutcome } from "./stream-parser.js";

export const TERMINAL_GRACE_MS = 2000;

type Options = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  timeoutMs: number;
  silenceMs?: number;
  graceMs?: number;
  signal?: AbortSignal;
  terminal?: boolean;
  onPid?: (pid: number) => void;
  onChunk?: (stream: "stdout" | "stderr", chunk: Buffer) => void;
};

export function killProcessTree(pid: number) {
  if (process.platform === "win32") {
    return spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore", windowsHide: true, timeout: 5000,
    }).status === 0;
  }
  try {
    process.kill(-pid, "SIGKILL");
    return true;
  } catch {
    return false;
  }
}

export async function processIdentity(pid: number): Promise<string | undefined> {
  if (!Number.isSafeInteger(pid) || pid < 1) return;
  try {
    if (process.platform === "win32") {
      const command = `$p = Get-Process -Id ${pid} -ErrorAction Stop; $p.StartTime.ToUniversalTime().Ticks`;
      const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command],
        { windowsHide: true, timeout: 3000 });
      return stdout.trim() || undefined;
    }
    if (process.platform === "linux") {
      const stat = await readFile("/proc/" + pid + "/stat", "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    }
  } catch {
    return undefined;
  }
}

function killExitedWindowsTree(pid: number, startedAt: number, exitedAt: number) {
  // taskkill requires a live root. Look up surviving children by their recorded parent PID.
  const command = [
    `$start = [DateTimeOffset]::FromUnixTimeMilliseconds(${startedAt}).LocalDateTime`,
    `$end = [DateTimeOffset]::FromUnixTimeMilliseconds(${exitedAt}).LocalDateTime`,
    `Get-CimInstance Win32_Process -Filter 'ParentProcessId = ${pid}' -ErrorAction Stop | Where-Object { $_.CreationDate -ge $start -and $_.CreationDate -le $end } | Select-Object -ExpandProperty ProcessId`,
  ].join("; ");
  const lookup = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8", windowsHide: true, timeout: 5000,
  });
  if (lookup.status !== 0) return false;
  const children = lookup.stdout.trim().split(/\s+/).filter(id => /^[1-9]\d*$/.test(id));
  return children.map(id => killProcessTree(Number(id))).every(Boolean);
}

export function runCliProcess(file: string, args: string[], options: Options) {
  return new Promise<{
    stdout: Buffer;
    stderr: Buffer;
    status: number | null;
    outcome: ReturnType<typeof terminalOutcome>;
    timedOut: boolean;
    error?: Error;
    cleanupFailed?: boolean;
    processAlive?: boolean;
  }>(resolve => {
    if (options.signal?.aborted) {
      resolve({ stdout: Buffer.alloc(0), stderr: Buffer.alloc(0), status: null, outcome: undefined,
        timedOut: false, error: new Error("Process stopped") });
      return;
    }
    const startedAt = Date.now();
    const child = spawn(file, args, {
      cwd: options.cwd, env: options.env, windowsHide: true, detached: process.platform !== "win32",
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outcome: ReturnType<typeof terminalOutcome>;
    let finished = false;
    let settlingCleanup = false;
    let exitedAt: number | undefined;

    const lines = options.terminal === false ? undefined : createInterface({ input: child.stdout, crlfDelay: Infinity });
    let timer = setTimeout(() => stop(), options.timeoutMs);
    const silence = options.silenceMs ? setTimeout(() => stop(), options.silenceMs) : undefined;
    const abort = () => stop(new Error("Process stopped"));
    options.signal?.addEventListener("abort", abort, { once: true });
    child.once("spawn", () => {
      try { if (child.pid !== undefined) options.onPid?.(child.pid); } catch (error) { stop(Error(String(error))); }
    });
    lines?.on("line", line => {
      if (finished) return;
      const terminal = terminalOutcome(line);
      if (terminal && !outcome) {
        clearTimeout(timer);
        timer = setTimeout(() => stop(), options.graceMs ?? TERMINAL_GRACE_MS);
      }
      outcome = terminal ?? outcome;
    });

    function finish(status: number | null, timedOut: boolean, error?: Error, cleanupFailed?: boolean, processAlive?: boolean) {
      finished = true;
      clearTimeout(timer);
      clearTimeout(silence);
      // Inherited pipes can stay open after the CLI itself has exited.
      options.signal?.removeEventListener("abort", abort);
      lines?.close();
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr), status, outcome, timedOut, error, cleanupFailed, processAlive });
    }

    function stop(error?: Error) {
      if (finished || settlingCleanup) return;
      const cleanupFailed = child.pid !== undefined && !(exitedAt && process.platform === "win32"
        ? killExitedWindowsTree(child.pid, startedAt, exitedAt)
        : killProcessTree(child.pid));
      if (cleanupFailed && !exitedAt) child.kill("SIGKILL");
      if (cleanupFailed && outcome === "success" && !error) {
        settlingCleanup = true;
        // A Windows process may exit while taskkill is resolving its PID.
        setTimeout(() => {
          const alive = !exitedAt && child.pid !== undefined && isAlive(child.pid);
          const message = Buffer.from("Warning: could not confirm CLI process-tree cleanup after terminal success.\n");
          stderr.push(message);
          try { options.onChunk?.("stderr", message); } catch { console.warn(message.toString().trim()); }
          if (!options.onChunk) console.warn(message.toString().trim());
          finish(child.exitCode, false, undefined, true, alive);
        }, 100);
        return;
      }
      finish(child.exitCode, !outcome && !error, error, cleanupFailed);
    }

    function capture(stream: "stdout" | "stderr", chunks: Buffer[]) {
      let bytes = 0;
      return (chunk: Buffer) => {
        if (finished) return;
        clearTimeout(silence);
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) stop(Error("CLI output exceeded 32 MiB per stream"));
        else {
          chunks.push(chunk);
          try { options.onChunk?.(stream, chunk); } catch (error) { stop(Error(String(error))); }
        }
      };
    }

    child.stdout.on("data", capture("stdout", stdout));
    child.stderr.on("data", capture("stderr", stderr));
    child.once("exit", () => { exitedAt = Date.now(); });
    child.once("close", status => { if (!finished && !settlingCleanup) finish(status, false); });
    child.once("error", stop);
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") stop(error);
    });
    child.stdin.end(options.input);
  });
}

function isAlive(pid: number) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

type Pty = {
  pid: number;
  kill(): void;
  write(text: string): void;
  onData(callback: (data: string) => void): { dispose(): void };
  onExit(callback: (event: { exitCode: number }) => void): { dispose(): void };
};

export function runCliPty(file: string, args: string[], options: Options): ReturnType<typeof runCliProcess> {
  const require = createRequire(import.meta.url);
  const pty = require("@lydell/node-pty") as { spawn(file: string, args: string[], options: object): Pty };
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(Error("Process stopped"));
      return;
    }
    const child = pty.spawn(file, args, { cwd: options.cwd, env: options.env, cols: 240, rows: 40 });
    const chunks: Buffer[] = [];
    let bytes = 0;
    let partial = "";
    let outcome: ReturnType<typeof terminalOutcome>;
    let timer = setTimeout(() => stop(), options.timeoutMs);
    const abort = () => stop(Error("Process stopped"));
    options.signal?.addEventListener("abort", abort, { once: true });
    const dataListener = child.onData(data => {
      try {
        const clean = stripVTControlCharacters(data);
        const buffer = Buffer.from(clean);
        bytes += buffer.length;
        if (bytes > 32 * 1024 * 1024) throw Error("CLI output exceeded 32 MiB");
        chunks.push(buffer);
        options.onChunk?.("stdout", buffer);
        const lines = (partial + clean).split("\n");
        partial = lines.pop()!;
        const terminal = lines.map(terminalOutcome).findLast(Boolean);
        if (terminal && !outcome) {
          clearTimeout(timer);
          timer = setTimeout(() => stop(), options.graceMs ?? TERMINAL_GRACE_MS);
        }
        outcome = terminal ?? outcome;
      } catch (error) {
        stop(Error(String(error)));
      }
    });
    const exitListener = child.onExit(({ exitCode }) => finish(exitCode, false));
    let finished = false;
    function finish(status: number | null, timedOut: boolean, error?: Error) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      dataListener.dispose();
      exitListener.dispose();
      resolve({ stdout: Buffer.concat(chunks), stderr: Buffer.alloc(0), status,
        outcome: terminalOutcome(partial) ?? outcome, timedOut, error });
    }
    function stop(error?: Error) {
      if (finished) return;
      if (!killProcessTree(child.pid)) {
        try { child.kill(); } catch (cleanupError) {
          if (outcome !== "success" || isAlive(child.pid)) error ??= Error(String(cleanupError));
          else console.warn("Could not confirm PTY cleanup after terminal success", child.pid);
        }
      }
      finish(null, !outcome && !error, error);
    }
    try {
      options.onPid?.(child.pid);
      child.write(options.input.trimEnd() + "\r\x1a\r");
    } catch (error) {
      stop(Error(String(error)));
    }
  });
}
