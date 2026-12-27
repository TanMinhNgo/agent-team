import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { git, Workspace } from "./workspace.js";

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 }); });

async function repository() {
  dir = await mkdtemp(join(tmpdir(), "agent-team-workspace-"));
  const repo = { repoPath: join(dir, "repo"), baseBranch: "main", repoMode: "new" as const };
  const workspace = new Workspace(join(dir, "worktrees"));
  await workspace.init(repo);
  await writeFile(join(repo.repoPath, "AGENTS.md"), "Project instructions\n");
  await writeFile(join(repo.repoPath, "example.txt"), "Original\n");
  await git(repo.repoPath, "add", ".");
  await git(repo.repoPath, "commit", "-m", "test: add fixtures");
  const task = { id: randomUUID(), specId: "core-lib", title: "Add \n\tflags\u0000 safely" };
  const { path } = await workspace.open(repo, task);
  return { repo, workspace, task, path };
}

it("preserves repo rules and commits only task changes", async () => {
  const { repo, workspace, task, path } = await repository();
  const start = await workspace.head(task);
  await workspace.briefing(task, "The task brief");
  await writeFile(join(path, ".agent-tasks", task.id, "qa-note.md"), "Untracked QA notes");
  await workspace.rules(task, { global: "Global", role: "Role", project: "Project" });
  expect(await readFile(join(path, "AGENTS.md"), "utf8")).toMatch(/Project instructions\r?\n\n\nGlobal\n\nRole\n\nProject/);
  await writeFile(join(path, "example.txt"), "Updated\n");
  for (const gitPath of ["node_modules", "nested/node_modules", ".cursor"]) {
    await mkdir(join(path, gitPath), { recursive: true });
    await writeFile(join(path, gitPath, gitPath === ".cursor" ? "cli.json" : "dependency.js"), "Generated");
  }
  await workspace.clearRules(task);
  const head = await workspace.commit(task, start);
  expect((await git(path, "log", "-1", "--format=%s")).trim()).toBe("feat(core-lib): Add flags safely");
  expect(await workspace.merge(repo, task, head, async () => true)).toBe(head);
  expect((await git(repo.repoPath, "ls-tree", "--name-only", "HEAD")).trim().split(/\r?\n/))
    .toEqual(["AGENTS.md", "example.txt"]);
  expect(await readFile(join(repo.repoPath, "AGENTS.md"), "utf8")).toMatch(/^Project instructions\r?\n$/);
  await rm(join(path, ".cursor", "cli.json"));
  await workspace.remove(repo, task);
  expect(await git(repo.repoPath, "worktree", "list")).not.toContain(task.id);
}, 20_000);

it.each(["untracked.txt", "example.txt"])("keeps the worktree and its hand-off when %s blocks removal", async file => {
  const { repo, workspace, task, path } = await repository();
  await workspace.briefing(task, "The task brief");
  await writeFile(join(path, file), "Keep this work");

  await expect(workspace.remove(repo, task)).rejects.toThrow(/contains modified or untracked files/);
  expect(await readFile(join(path, file), "utf8")).toBe("Keep this work");
  expect(await readFile(join(path, ".agent-tasks", task.id, "brief.md"), "utf8")).toBe("The task brief");
  expect(await git(repo.repoPath, "worktree", "list")).toContain(task.id);
}, 20_000);

it("removes a merged worktree that contains npm workspace links", async () => {
  const { repo, workspace, task, path } = await repository();
  await mkdir(join(path, "apps", "api"), { recursive: true });
  await writeFile(join(path, "apps", "api", "index.js"), "");
  const head = await workspace.commit(task, await workspace.head(task));
  await workspace.merge(repo, task, head, async () => true);
  await mkdir(join(path, "node_modules", "@app"), { recursive: true });
  await symlink(join(path, "apps", "api"), join(path, "node_modules", "@app", "api"), "junction");
  await workspace.remove(repo, task);
  expect(existsSync(path)).toBe(false);
  expect(existsSync(join(repo.repoPath, "apps", "api", "index.js"))).toBe(true);
}, 20_000);

it("brings the base into a task branch and leaves conflicts for the worker", async () => {
  const { repo, workspace, task, path } = await repository();
  const start = await workspace.head(task);
  await writeFile(join(path, "CONTACT.md"), "Task note\n");
  await writeFile(join(path, "example.txt"), "Task edit\n");
  await workspace.commit(task, start);
  await writeFile(join(repo.repoPath, "CONTACT.md"), "Base note\n");
  await writeFile(join(repo.repoPath, "example.txt"), "Base edit\n");
  await git(repo.repoPath, "add", ".");
  await git(repo.repoPath, "commit", "-m", "test: edit the same files");

  expect(await workspace.update(repo, task)).toEqual(["example.txt"]);
  const notes = await readFile(join(path, "CONTACT.md"), "utf8");
  expect(notes).toContain("Task note");
  expect(notes).toContain("Base note");
  expect(notes).not.toContain("<<<<<<<");

  await writeFile(join(path, "example.txt"), "Both edits\n");
  const head = await workspace.commit(task, await workspace.head(task));
  expect(await workspace.update(repo, task)).toEqual([]);
  expect(await workspace.merge(repo, task, head, async () => true)).toBe(head);
  expect(await readFile(join(repo.repoPath, "example.txt"), "utf8")).toMatch(/^Both edits/);
}, 20_000);

it("refuses a dirty base and a conflicting merge while preserving both branches", async () => {
  const { repo, workspace, task, path } = await repository();
  const start = await workspace.head(task);
  await writeFile(join(path, "example.txt"), "Task edit\n");
  const head = await workspace.commit(task, start);
  await writeFile(join(repo.repoPath, "example.txt"), "User edit\n");
  await expect(workspace.merge(repo, task, head, async () => true)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await readFile(join(repo.repoPath, "example.txt"), "utf8")).toBe("User edit\n");
  await git(repo.repoPath, "commit", "-am", "test: edit same line");
  const base = await git(repo.repoPath, "rev-parse", "HEAD");
  await expect(workspace.merge(repo, task, head, async () => true)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await git(repo.repoPath, "rev-parse", "HEAD")).toBe(base);
  expect(await workspace.head(task)).toBe(head);
  expect(await git(path, "status", "--porcelain")).toBe("");
}, 20_000);

it("re-verifies the task against a newer base before updating it", async () => {
  const { repo, workspace, task, path } = await repository();
  const start = await workspace.head(task);
  await writeFile(join(path, "example.txt"), "Task edit\n");
  const head = await workspace.commit(task, start);
  await git(repo.repoPath, "commit", "--allow-empty", "-m", "test: advance base");
  const verify = vi.fn(async () => true);
  const merged = await workspace.merge(repo, task, head, verify);
  expect(verify).toHaveBeenCalledOnce();
  expect(merged).not.toBe(head);
  expect((await git(repo.repoPath, "rev-parse", "HEAD")).trim()).toBe(merged);
}, 20_000);

it("preserves an ignored user file that would be overwritten by the merge", async () => {
  const { repo, workspace, task, path } = await repository();
  const start = await workspace.head(task);
  await writeFile(join(path, "local.txt"), "Task edit\n");
  const head = await workspace.commit(task, start);
  await writeFile(join(repo.repoPath, ".gitignore"), "local.txt\n");
  await git(repo.repoPath, "add", ".gitignore");
  await git(repo.repoPath, "commit", "-m", "test: ignore user file");
  await writeFile(join(repo.repoPath, "local.txt"), "User file\n");
  await expect(workspace.merge(repo, task, head, async () => true)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await readFile(join(repo.repoPath, "local.txt"), "utf8")).toBe("User file\n");
}, 20_000);
