import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { terminalOutcome } from "./stream-parser.js";

export const TERMINAL_GRACE_MS = 2000;

type Options = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  timeoutMs: number;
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
    let exitedAt: number | undefined;

    const lines = options.terminal === false ? undefined : createInterface({ input: child.stdout, crlfDelay: Infinity });
    let timer = setTimeout(() => stop(), options.timeoutMs);
    const abort = () => stop(new Error("Process stopped"));
    options.signal?.addEventListener("abort", abort, { once: true });
    child.once("spawn", () => { if (child.pid !== undefined) options.onPid?.(child.pid); });
    lines?.on("line", line => {
      if (finished || outcome) return;
      outcome = terminalOutcome(line);
      if (outcome) {
        clearTimeout(timer);
        timer = setTimeout(() => stop(), options.graceMs ?? TERMINAL_GRACE_MS);
      }
    });

    function finish(status: number | null, timedOut: boolean, error?: Error, cleanupFailed?: boolean) {
      finished = true;
      clearTimeout(timer);
      // Inherited pipes can stay open after the CLI itself has exited.
      options.signal?.removeEventListener("abort", abort);
      lines?.close();
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      resolve({ stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr), status, outcome, timedOut, error, cleanupFailed });
    }

    function stop(error?: Error) {
      if (finished) return;
      const cleanupFailed = child.pid !== undefined && !(exitedAt && process.platform === "win32"
        ? killExitedWindowsTree(child.pid, startedAt, exitedAt)
        : killProcessTree(child.pid));
      if (cleanupFailed && !exitedAt) child.kill("SIGKILL");
      finish(child.exitCode, !outcome && !error, error, cleanupFailed);
    }

    function capture(stream: "stdout" | "stderr", chunks: Buffer[]) {
      let bytes = 0;
      return (chunk: Buffer) => {
        if (finished) return;
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) stop(Error("CLI output exceeded 32 MiB per stream"));
        else {
          chunks.push(chunk);
          options.onChunk?.(stream, chunk);
        }
      };
    }

    child.stdout.on("data", capture("stdout", stdout));
    child.stderr.on("data", capture("stderr", stderr));
    child.once("exit", () => { exitedAt = Date.now(); });
    child.once("close", status => { if (!finished) finish(status, false); });
    child.once("error", stop);
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") stop(error);
    });
    child.stdin.end(options.input);
  });
}
