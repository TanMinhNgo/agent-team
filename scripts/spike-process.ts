import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { terminalOutcome } from "../packages/adapters/src/stream-parser.js";

export const TERMINAL_GRACE_MS = 2000;

type Options = {
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  timeoutMs: number;
  graceMs?: number;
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
    const startedAt = Date.now();
    const child = spawn(file, args, {
      cwd: options.cwd, env: options.env, windowsHide: true, detached: process.platform !== "win32",
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outcome: ReturnType<typeof terminalOutcome>;
    let finished = false;
    let exitedAt: number | undefined;

    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let timer = setTimeout(() => stop(), options.timeoutMs);
    lines.on("line", line => {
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
      lines.close();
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

    function capture(chunks: Buffer[]) {
      let bytes = 0;
      return (chunk: Buffer) => {
        if (finished) return;
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) stop(Error("CLI output exceeded 32 MiB per stream"));
        else chunks.push(chunk);
      };
    }

    child.stdout.on("data", capture(stdout));
    child.stderr.on("data", capture(stderr));
    child.once("exit", () => { exitedAt = Date.now(); });
    child.once("close", status => { if (!finished) finish(status, false); });
    child.once("error", stop);
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") stop(error);
    });
    child.stdin.end(options.input);
  });
}
