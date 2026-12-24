import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { childEnvironment, runCliProcess, type RunRequest } from "@agent-team/adapters";
import type { TaskEvidence } from "@agent-team/shared";

const scriptNames = ["test", "lint", "build"] as const;
type Manifest = { scripts?: Record<string, string>; dependencies?: object; devDependencies?: object;
  optionalDependencies?: object; workspaces?: unknown; packageManager?: string };

export async function verify(cwd: string, request: Pick<RunRequest, "signal" | "onPid" | "onOutput"> = {}) {
  const checks: TaskEvidence["checks"] = [];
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
  if (!scripts.length) return { checks, ok: true };
  if (manifest.packageManager && !manifest.packageManager.startsWith("npm@")) {
    return { checks, ok: false, note: "Trình kiểm tra hỗ trợ các dự án dùng npm." };
  }
  const nodeDir = dirname(process.execPath);
  const npm = [process.env.npm_execpath, join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
    join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), "/usr/share/nodejs/npm/bin/npm-cli.js"]
    .find(path => path && isAbsolute(path) && path.endsWith("npm-cli.js") && existsSync(path));
  if (!npm) return { checks, ok: false, note: "Không tìm thấy npm-cli.js để chạy kiểm tra." };
  const signal = request.signal ? AbortSignal.any([request.signal, AbortSignal.timeout(300_000)]) : AbortSignal.timeout(300_000);
  const run = (args: string[]) => runCliProcess(process.execPath, [npm, ...args], {
    cwd, env: childEnvironment(), input: "", timeoutMs: 300_000, terminal: false, signal,
    onPid: request.onPid, onChunk: request.onOutput,
  });
  const succeeded = (result: Awaited<ReturnType<typeof run>>) =>
    result.status === 0 && !result.error && !result.timedOut && !result.cleanupFailed;
  if (manifest.workspaces || [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies]
    .some(deps => deps && Object.keys(deps).length)) {
    const locked = ["package-lock.json", "npm-shrinkwrap.json"].some(file => existsSync(join(cwd, file)));
    const install = await run([locked ? "ci" : "install", "--ignore-scripts", "--no-audit", "--no-fund",
      ...(!locked ? ["--no-package-lock"] : [])]);
    if (!succeeded(install)) return { checks, ok: false, note: "Không cài được các phụ thuộc npm. Xem log của lần kiểm tra." };
  }
  for (const name of scripts) {
    const result = await run(["run", name]);
    const ok = succeeded(result);
    checks.push({ name, ok, detail: ok ? "Kiểm tra thành công." :
      signal.aborted || result.timedOut ? "Kiểm tra bị dừng hoặc hết thời gian." :
        `Kiểm tra thất bại (mã thoát ${result.status ?? "không có"}). Xem log để biết chi tiết.` });
  }
  const failed = checks.filter(check => !check.ok).map(check => check.name);
  return { checks, ok: failed.length === 0, note: failed.length ? "Kiểm tra thất bại: " + failed.join(", ") + "." : undefined };
}
