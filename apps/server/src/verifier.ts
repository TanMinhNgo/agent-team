import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { childEnvironment, runCliProcess, type RunRequest } from "@agent-team/adapters";
import type { TaskEvidence } from "@agent-team/shared";

/** Shared by install, test, lint and build. */
const TIMEOUT_MS = 900_000;
const scriptNames = ["test", "lint", "build"] as const;
type Manifest = { scripts?: Record<string, string>; dependencies?: object; devDependencies?: object;
  optionalDependencies?: object; workspaces?: unknown; packageManager?: string };

export function verificationTail(stdout: Buffer, stderr: Buffer, limit = 4000) {
  const outputs = [stdout, stderr].map(stream => stripVTControlCharacters(stream.subarray(-16_000).toString("utf8"))
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").trim()).filter(Boolean);
  if (outputs.length < 2) return (outputs[0] ?? "").slice(-limit);
  const [out, err] = outputs as [string, string];
  const stdoutBudget = Math.max(Math.floor(limit / 2) - 1, limit - 1 - err.length);
  const stderrBudget = Math.max(Math.ceil(limit / 2), limit - 1 - out.length);
  return out.slice(-stdoutBudget) + "\n" + err.slice(-stderrBudget);
}

export async function verify(cwd: string, request: Pick<RunRequest, "signal" | "onPid" | "onOutput" | "env"> = {}, installOnly = false) {
  const checks: TaskEvidence["checks"] = [];
  const failures: { command: string; output: string }[] = [];
  const source = await readFile(join(cwd, "package.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (source === undefined) return { checks, ok: true };
  let manifest: Manifest;
  try {
    manifest = JSON.parse(source);
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw Error("Invalid package.json");
  } catch {
    return { checks, ok: false, note: "Không thể đọc package.json hợp lệ." };
  }
  const scripts = scriptNames.filter(name => typeof manifest.scripts?.[name] === "string" && manifest.scripts[name].trim());
  if (!scripts.length && !installOnly) return { checks, ok: true };
  if (manifest.packageManager && !manifest.packageManager.startsWith("npm@")) {
    return { checks, ok: false, note: "Trình kiểm tra hỗ trợ các dự án dùng npm." };
  }
  const nodeDir = dirname(process.execPath);
  const npm = [process.env.npm_execpath, join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
    join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), "/usr/share/nodejs/npm/bin/npm-cli.js"]
    .find(path => path && isAbsolute(path) && path.endsWith("npm-cli.js") && existsSync(path));
  if (!npm) return { checks, ok: false, note: "Không tìm thấy npm-cli.js để chạy kiểm tra." };
  const signal = request.signal ? AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
  const run = (args: string[]) => runCliProcess(process.execPath, [npm, ...args], {
    cwd, env: { ...childEnvironment(), ...request.env }, input: "", timeoutMs: TIMEOUT_MS, terminal: false, signal,
    onPid: request.onPid, onChunk: request.onOutput,
  });
  const succeeded = (result: Awaited<ReturnType<typeof run>>) =>
    result.status === 0 && !result.error && !result.timedOut && !result.cleanupFailed;
  if (manifest.workspaces || [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies]
    .some(deps => deps && Object.keys(deps).length)) {
    const locked = ["package-lock.json", "npm-shrinkwrap.json"].some(file => existsSync(join(cwd, file)));
    const install = await run([locked ? "ci" : "install", "--ignore-scripts", "--no-audit", "--no-fund",
      ...(!locked ? ["--no-package-lock"] : [])]);
    checks.push({ name: "install", ok: succeeded(install),
      detail: `npm ${locked ? "ci" : "install"}: ` + (succeeded(install) ? "Cài đặt thành công." : "Cài đặt thất bại.") });
    if (!succeeded(install)) return { checks, ok: false, note: "Không cài được các phụ thuộc npm. Xem log của lần kiểm tra.",
      failures: [{ command: locked ? "npm ci" : "npm install", output: verificationTail(install.stdout, install.stderr) }] };
  }
  if (installOnly) return { checks, ok: true };
  for (const name of scripts) {
    const result = await run(["run", name]);
    const ok = succeeded(result);
    const output = ok ? "" : verificationTail(result.stdout, result.stderr);
    if (!ok) failures.push({ command: "npm run " + name, output });
    const detail = ok ? "Kiểm tra thành công." :
      signal.aborted || result.timedOut ? "Kiểm tra bị dừng hoặc hết thời gian." :
        `Kiểm tra thất bại (mã thoát ${result.status ?? "không có"}).`;
    checks.push({ name, ok, detail: output ? detail + "\n" + verificationTail(result.stdout, result.stderr, 600) : detail });
  }
  const failed = checks.filter(check => !check.ok).map(check => check.name);
  return { checks, failures, ok: failed.length === 0, note: failed.length ? "Kiểm tra thất bại: " + failed.join(", ") + "." : undefined };
}
