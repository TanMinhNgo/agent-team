import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { CreateProjectRequest } from "@agent-team/shared";
import { ApiError } from "./http.js";

export async function repoPath({ repoPath: input, repoMode, baseBranch }: CreateProjectRequest) {
  if (baseBranch === "@" || baseBranch.startsWith("-") || baseBranch.includes("..") ||
      baseBranch.includes("@{") || /[\s~^:?*[\\\x00-\x1f\x7f]/.test(baseBranch) ||
      baseBranch.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".lock")) ||
      baseBranch.endsWith(".")) {
    throw new ApiError(400, "VALIDATION_ERROR", "Tên nhánh gốc không hợp lệ.");
  }
  const invalid = () => new ApiError(400, "INVALID_REPO_PATH",
    "Hãy dùng đường dẫn tuyệt đối đến kho Git cục bộ hoặc đến thư mục mới, trống, có thư mục cha tồn tại.");
  const isLocal = (path: string) => process.platform !== "win32" || /^[a-z]:[/\\][^:]*$/i.test(path);
  if (!isAbsolute(input) || /[\x00-\x1f]/.test(input) ||
      !isLocal(input)) throw invalid();
  try {
    const path = resolve(input);
    if (repoMode === "existing") {
      const canonical = await realpath(path);
      if (!isLocal(canonical)) throw invalid();
      const git = await stat(join(canonical, ".git"));
      if (!git.isDirectory() && !git.isFile()) throw invalid();
      return canonical;
    }
    const canonical = await realpath(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (canonical) {
      if (!isLocal(canonical) || (await readdir(canonical)).length > 0) throw invalid();
      return canonical;
    }
    const danglingEntry = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    const parent = await realpath(dirname(path));
    if (danglingEntry || !isLocal(parent) || !(await stat(parent)).isDirectory()) throw invalid();
    return join(parent, basename(path));
  } catch {
    throw invalid();
  }
}
