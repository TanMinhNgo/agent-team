import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { childEnvironment, cursorConfig, cursorRecoveryFiles, restoreCursorPolicy } from "@agent-team/adapters";
import { ApiError } from "./http.js";

const exec = promisify(execFile);
const ruleFiles = ["CLAUDE.md", "AGENTS.md", "GEMINI.md"];
const reserved = [...ruleFiles, ".agent-tasks", ".env", ".env.local", cursorConfig, ...cursorRecoveryFiles];
const dependencies = ":(glob,icase)**/node_modules/**";
const excluded = [...reserved.map(path => ":(top,exclude,icase)" + path), ":(exclude,glob,icase)**/node_modules/**"];
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);

type Repo = { repoPath: string; baseBranch: string; repoMode: "existing" | "new" };
type Task = { id: string };
type Layers = { global: string; role: string; project: string };

export async function git(cwd: string, ...args: string[]) {
  const bin = process.platform === "win32" ? "git.exe" : "git";
  const file = (process.env.PATH ?? "").split(delimiter).filter(isAbsolute).map(dir => join(dir, bin)).find(existsSync);
  if (!file) throw Error("Git executable not found on PATH");
  const { stdout } = await exec(file, ["-c", "core.hooksPath=" + (process.platform === "win32" ? "NUL" : "/dev/null"),
    "-c", "core.fsmonitor=false", "-c", "merge.autostash=false",
    "-c", "user.name=Agent Team", "-c", "user.email=agent-team@localhost", ...args],
  { cwd, env: { ...childEnvironment(), GIT_TERMINAL_PROMPT: "0" }, windowsHide: true, timeout: args.some(arg => arg === "push" || arg === "fetch") ? 300_000 : 60_000,
    maxBuffer: 4 * 1024 * 1024, encoding: "utf8" });
  return stdout;
}

function base(repo: Repo) {
  return "refs/heads/" + repo.baseBranch;
}

function localBranch(task: Task) {
  return "agent-task/" + task.id;
}

async function entry(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

export function ruleText(layers: Layers) {
  return [layers.global, layers.role, layers.project].filter(content => content.trim()).join("\n\n");
}

export class Workspace {
  constructor(private readonly root: string) {
    if (!isAbsolute(root)) throw Error("AGENT_WORKTREE_ROOT must be an absolute path");
  }

  path(task: Task) {
    if (!/^[0-9a-f-]{36}$/i.test(task.id)) throw Error("Invalid task ID");
    return resolve(this.root, task.id);
  }

  async init(repo: Repo) {
    if (repo.repoMode !== "new") return;
    await mkdir(repo.repoPath, { recursive: true });
    if (!await entry(join(repo.repoPath, ".git"))) await git(repo.repoPath, "init", "--initial-branch=" + repo.baseBranch);
    if (!await git(repo.repoPath, "rev-parse", "--verify", base(repo)).catch(() => undefined)) {
      const head = (await git(repo.repoPath, "symbolic-ref", "HEAD")).trim();
      if (head !== base(repo) || (await git(repo.repoPath, "status", "--porcelain")).trim()) {
        throw conflict("Hãy giữ thư mục dự án mới trống trước khi khởi tạo Git.");
      }
      await git(repo.repoPath, "commit", "--allow-empty", "-m", "chore: initialize repository");
    }
  }

  async open(repo: Repo, task: Task) {
    await this.init(repo);
    const path = this.path(task);
    const branch = localBranch(task);
    const info = await entry(path);
    if (!info) {
      await mkdir(this.root, { recursive: true });
      const exists = await git(repo.repoPath, "rev-parse", "--verify", "refs/heads/" + branch).catch(() => undefined);
      if (exists) await git(repo.repoPath, "worktree", "add", path, branch);
      else await git(repo.repoPath, "worktree", "add", "--no-track", "-b", branch, path, base(repo));
    }
    if (info && !info.isDirectory() || (await git(path, "symbolic-ref", "HEAD")).trim() !== "refs/heads/" + branch) {
      throw conflict("Thư mục worktree của tác vụ không hợp lệ.");
    }
    const marker = (await git(path, "rev-parse", "--path-format=absolute", "--git-common-dir")).trim();
    const expected = (await git(repo.repoPath, "rev-parse", "--path-format=absolute", "--git-common-dir")).trim();
    if (marker !== expected) throw conflict("Worktree không thuộc kho Git của dự án.");
    if ((await entry(join(path, ".cursor")))?.isDirectory() &&
      (await Promise.all(cursorRecoveryFiles.map(file => entry(join(path, file))))).some(Boolean)) {
      if ((await git(path, "ls-files", "--", ...cursorRecoveryFiles.map(file => ":(icase)" + file))).trim()) {
        throw conflict("Kho Git đang theo dõi tệp khôi phục dành riêng cho Cursor.");
      }
      restoreCursorPolicy(path);
    }
    return { path, branch };
  }

  async inDetachedWorktree<T>(repo: Repo, run: Task, execute: (cwd: string) => Promise<T>) {
    const cwd = this.path(run);
    await mkdir(this.root, { recursive: true });
    await git(repo.repoPath, "worktree", "add", "--detach", cwd, base(repo));
    try {
      return await execute(cwd);
    } finally {
      await git(repo.repoPath, "worktree", "remove", cwd).catch(error => console.warn("Cannot remove Lead worktree", error));
    }
  }

  async handoff(task: Task, name: "brief.md" | "result.json" | "review.md", content: string) {
    let dir = this.path(task);
    for (const part of [".agent-tasks", task.id]) {
      dir = join(dir, part);
      const info = await entry(dir);
      if (info && !info.isDirectory()) throw conflict("Đường dẫn bàn giao trong worktree không hợp lệ.");
      if (!info) await mkdir(dir);
    }
    const file = join(dir, name);
    const info = await entry(file);
    if (info && (!info.isFile() || info.nlink !== 1)) throw conflict("Tệp bàn giao trong worktree không hợp lệ.");
    await writeFile(file, content, "utf8");
  }

  async briefing(task: Task, brief: string) {
    await this.handoff(task, "brief.md", brief);
  }

  async rules(task: Task, layers: Layers) {
    const cwd = this.path(task);
    const added = ruleText(layers);
    if (!added) return;
    for (const name of ruleFiles) {
      const file = join(cwd, name);
      const info = await entry(file);
      if (info && (!info.isFile() || info.nlink !== 1)) throw conflict("Tệp hướng dẫn trong worktree không hợp lệ.");
      const original = info ? await readFile(file) : Buffer.alloc(0);
      await writeFile(file, Buffer.concat([original, Buffer.from((info ? "\n\n" : "") + added + "\n")]));
    }
  }

  async clearRules(task: Task) {
    const cwd = this.path(task);
    for (const name of ruleFiles) {
      const tracked = await git(cwd, "ls-files", "--", ":(icase)" + name);
      if (tracked) await git(cwd, "restore", "--source=HEAD", "--worktree", "--", ":(icase)" + name);
      else await rm(join(cwd, name), { force: true });
    }
  }

  async head(task: Task) {
    return (await git(this.path(task), "rev-parse", "HEAD")).trim();
  }

  async commit(task: Task & { specId: string; title: string }, expectedHead: string) {
    const cwd = this.path(task);
    if (await this.head(task) !== expectedHead || (await git(cwd, "diff", "--cached", "--name-only")).trim()) {
      throw conflict("CLI đã sửa lịch sử Git hoặc vùng staging của worktree.");
    }
    await git(cwd, "add", "--all", "--", ".", ...excluded);
    if ((await git(cwd, "diff", "--cached", "--name-only")).trim()) {
      const scope = task.specId.replace(/[^a-z\d_-]/gi, "-").slice(0, 48) || "task";
      const prefix = `feat(${scope}): `;
      const title = task.title.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();
      const subject = Array.from(title).slice(0, 120 - prefix.length).join("").trimEnd() || "Complete task";
      await git(cwd, "commit", "-m", prefix + subject);
    }
    return this.head(task);
  }

  /** Merges with both sides kept in the append-only files that every task edits. */
  private async mergeInto(cwd: string, ...args: string[]) {
    const attributes = join(this.root, "merge.gitattributes");
    await writeFile(attributes, "CONTACT.md merge=union\n.gitignore merge=union\n");
    await git(cwd, "-c", "core.attributesFile=" + attributes, "merge", "--no-ff", "--no-overwrite-ignore", ...args);
  }

  /** Brings the base branch into the task branch. Conflicts are committed with their markers for the worker to resolve. */
  async update(repo: Repo, task: Task) {
    const cwd = this.path(task);
    const start = (await git(cwd, "rev-parse", "--verify", base(repo))).trim();
    const dirty = (await git(cwd, "status", "--porcelain", "--", ".", ...excluded)).trim();
    if (!dirty && (await git(cwd, "merge-base", start, "HEAD")).trim() !== start) {
      try {
        await this.mergeInto(cwd, "--no-edit", start);
      } catch (error) {
        if (!(await git(cwd, "diff", "--name-only", "--diff-filter=U")).trim()) {
          await git(cwd, "merge", "--abort").catch(() => {});
          throw error;
        }
        await git(cwd, "commit", "--all", "--no-edit");
      }
    }
    return this.conflicts(repo, task);
  }

  async conflicts(repo: Repo, task: Task) {
    return (await git(this.path(task), "diff", "--name-only", "-z", "-G^<<<<<<< ", base(repo) + "...HEAD")).split("\0").filter(Boolean);
  }

  /** Whether the commit adds anything to the base branch. */
  async ahead(repo: Repo, sha: string) {
    return Number((await git(repo.repoPath, "rev-list", "--count", base(repo) + ".." + sha)).trim()) > 0;
  }

  /** Finds the checkout of the base branch, if any, and refuses to touch it while it has uncommitted work. */
  private async baseCheckout(repo: Repo) {
    const branch = base(repo);
    const checkedOut = (await git(repo.repoPath, "worktree", "list", "--porcelain", "-z")).split("\0\0")
      .map(block => block.split("\0")).find(lines => lines.includes("branch " + branch))?.[0]?.slice("worktree ".length);
    const assertClean = async () => {
      if (checkedOut && (await git(checkedOut, "status", "--porcelain")).trim()) {
        throw conflict("Nhánh gốc có thay đổi chưa commit. Hãy lưu các thay đổi rồi phê duyệt lại.");
      }
    };
    await assertClean();
    return { checkedOut, assertClean };
  }

  /** Fast-forwards the base branch, including its checkout. */
  async advance(repo: Repo, sha: string) {
    const branch = base(repo);
    const start = (await git(repo.repoPath, "rev-parse", "--verify", branch)).trim();
    if (start === sha) return;
    if ((await git(repo.repoPath, "merge-base", start, sha).catch(() => "")).trim() !== start) {
      throw conflict(`Nhánh ${repo.baseBranch} ở máy có commit chưa có trên GitHub. Hãy đồng bộ hai bên rồi thử lại.`);
    }
    const { checkedOut } = await this.baseCheckout(repo);
    try {
      if (checkedOut) {
        if ((await git(checkedOut, "symbolic-ref", "HEAD")).trim() !== branch) throw Error("Base branch changed checkout");
        await git(checkedOut, "merge", "--ff-only", "--no-overwrite-ignore", sha);
      } else {
        await git(repo.repoPath, "update-ref", branch, sha, start);
      }
    } catch {
      throw conflict("Không thể cập nhật nhánh gốc. Hãy kiểm tra trạng thái Git rồi phê duyệt lại.");
    }
  }

  /** `land` may merge somewhere else first and returns the commit the local base must move to. */
  async merge(repo: Repo, task: Task, verifiedHead: string, verify: () => Promise<boolean>,
    land = async (head: string) => head) {
    const cwd = this.path(task);
    const branch = base(repo);
    const { assertClean } = await this.baseCheckout(repo);
    const start = (await git(repo.repoPath, "rev-parse", "--verify", branch)).trim();
    const head = await this.head(task);
    // The base may already contain this task after a process crash between Git and PostgreSQL.
    if (start === head && head === verifiedHead) return head;
    if (head !== verifiedHead) {
      // An earlier approval may have merged and verified the base here before landing failed.
      const [first, second] = (await git(cwd, "log", "-1", "--format=%P")).trim().split(" ");
      if (first !== verifiedHead || !second || await this.ahead(repo, second)) {
        throw conflict("Worktree đã thay đổi sau lần duyệt. Hãy yêu cầu kiểm tra lại.");
      }
    }
    const protectedPaths = [...reserved.map(name => ":(icase)" + name), dependencies];
    if ((await git(cwd, "log", "--format=%H", "--full-history", start + ".." + head, "--", ...protectedPaths)).trim()) {
      throw conflict("Lịch sử tác vụ chứa tệp hướng dẫn, bàn giao hoặc cấu hình cục bộ. Hãy kiểm tra worktree.");
    }
    if ((await git(cwd, "status", "--porcelain", "--untracked-files=no")).trim()) {
      throw conflict("Worktree có thay đổi chưa commit. Hãy yêu cầu kiểm tra lại.");
    }
    const ancestor = (await git(cwd, "merge-base", start, head)).trim();
    if (ancestor !== start) {
      try {
        await this.mergeInto(cwd, "--no-commit", start);
      } catch {
        await git(cwd, "merge", "--abort").catch(() => {});
        throw conflict("Xung đột với nhánh gốc. Hãy yêu cầu sửa tác vụ trước khi phê duyệt lại.");
      }
      try {
        const tree = await git(cwd, "write-tree");
        if (!await verify() || (await git(cwd, "diff", "--name-only")).trim() ||
          await git(cwd, "write-tree") !== tree || await this.head(task) !== head) {
          throw conflict("Kiểm tra lại sau khi cập nhật nhánh gốc thất bại. Hãy yêu cầu sửa tác vụ.");
        }
        await git(cwd, "commit", "--no-edit");
      } catch (error) {
        await git(cwd, "merge", "--abort").catch(() => {});
        throw error;
      }
    }
    const merged = await this.head(task);
    await assertClean();
    if ((await git(repo.repoPath, "rev-parse", "--verify", branch)).trim() !== start) {
      throw conflict("Nhánh gốc vừa thay đổi. Hãy phê duyệt lại.");
    }
    const landed = await land(merged);
    await this.advance(repo, landed);
    return landed;
  }

  async remove(repo: Repo, task: Task) {
    const cwd = this.path(task);
    const excludes = cwd + ".remove-ignore";
    await writeFile(excludes, "/.agent-tasks/\nnode_modules/\n", { flag: "wx" });
    try {
      await git(repo.repoPath, "-c", "core.excludesFile=" + excludes, "worktree", "remove", cwd);
    } catch (error) {
      // Git on Windows unregisters the worktree, then fails on npm workspace links whose target it already deleted.
      if (await entry(join(cwd, ".git"))) throw error;
      await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      await rm(excludes, { force: true });
    }
  }
}
