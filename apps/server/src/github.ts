import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { childEnvironment } from "@agent-team/adapters";
import type { ConnectGithubRequest, TaskEvidence } from "@agent-team/shared";
import { ApiError } from "./http.js";
import { git, type Workspace } from "./workspace.js";

const exec = promisify(execFile);
const failure = (message: string) => new ApiError(409, "CONFLICT", message);

type Repo = Parameters<Workspace["init"]>[0];
type Task = { id: string; specId: string; title: string; goal: string; evidence: TaskEvidence | null };
type Pull = { number: number; html_url: string; state: "open" | "closed"; merged?: boolean; merge_commit_sha: string | null; head: { sha: string } };

/** The GitHub CLI holds the login; this server never reads or stores a token. */
function ghPath() {
  const configured = process.env.GH_CLI_PATH;
  const bin = process.platform === "win32" ? "gh.exe" : "gh";
  const file = configured || (process.env.PATH ?? "").split(delimiter).filter(isAbsolute).map(dir => join(dir, bin)).find(existsSync);
  if (!file || !isAbsolute(file)) throw failure("Không tìm thấy GitHub CLI (gh). Hãy cài gh rồi chạy gh auth login.");
  return file;
}

async function gh(args: string[], input?: object): Promise<string> {
  const file = ghPath();
  const script = /\.[cm]?js$/i.test(file);
  try {
    const running = exec(script ? process.execPath : file, [...(script ? [file] : []), ...args, ...(input ? ["--input", "-"] : [])], {
      env: { ...childEnvironment(), GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" },
      windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8",
    });
    running.child.stdin?.end(input ? JSON.stringify(input) : "");
    return (await running).stdout;
  } catch (error) {
    const { code, stderr = "" } = error as { code?: unknown; stderr?: string };
    if (code === 4 || /gh auth login/.test(stderr)) throw failure("GitHub CLI chưa đăng nhập. Hãy chạy gh auth login.");
    throw failure("GitHub báo lỗi: " + (stderr.trim().slice(0, 500) || "không có phản hồi. Hãy kiểm tra kết nối mạng."));
  }
}

const api = async <T>(method: string, path: string, input?: object) =>
  JSON.parse(await gh(["api", "--method", method, path], input)) as T;

const url = (repo: string) => `https://github.com/${repo}.git`;

async function remote(cwd: string, ...args: string[]) {
  const helper = `!'${ghPath().replaceAll("\\", "/")}' auth git-credential`;
  try {
    return await git(cwd, "-c", "credential.helper=", "-c", "credential.helper=" + helper, ...args);
  } catch (error) {
    const { stderr = "" } = error as { stderr?: string };
    if (/non-fast-forward|fetch first|\[rejected\]/.test(stderr)) {
      throw failure("Nhánh trên GitHub có commit mà máy này chưa có. Hãy kiểm tra nhánh đó trên GitHub.");
    }
    throw failure("Git không kết nối được với GitHub: " + stderr.trim().slice(-500));
  }
}

/** Zero-width spaces keep agent text such as "@app/shared" or "fixes #1" from notifying people or closing issues. */
const plain = (text: string) => text.replace(/([@#])(?=\w)/g, "$1\u200b");

const branchName = (task: Task) => `agent/${task.specId.replace(/[^a-z\d_-]/gi, "-").slice(0, 48)}-${task.id.slice(0, 8)}`;

export function pullBody({ goal, evidence }: Task) {
  return plain([
    "## Mục tiêu", goal,
    "## Tiêu chí nghiệm thu", ...(evidence?.criteria ?? []).map(criterion => "- " + criterion.text),
    "## Kiểm tra tự động",
    ...(evidence?.checks.length ? evidence.checks.map(check => `- ${check.ok ? "✅" : "❌"} ${check.name}`) : ["Dự án chưa có lệnh kiểm tra."]),
  ].join("\n")).slice(0, 60_000);
}

export function reviewBody(evidence: TaskEvidence, reviewer: string) {
  return plain([
    `## ${evidence.review?.pass ? "✅ Đạt" : "❌ Chưa đạt"} (${reviewer} review)`,
    ...evidence.criteria.flatMap(({ met, text, proof, fix }) => [
      `- ${met === null ? "⚪" : met ? "✅" : "❌"} ${text}`,
      ...(proof ? [`  - ${met === false ? "Vì sao chưa đạt" : "Bằng chứng"}: ${proof}`] : []),
      ...(fix ? ["  - Cần sửa: " + fix] : []),
    ]),
    "", "### Nhận xét", ...(evidence.review?.comments ?? []).map(comment => "- " + comment.text),
  ].join("\n")).slice(0, 60_000);
}

export const fetchBase = (project: Repo, repo: string) =>
  remote(project.repoPath, "fetch", "--no-tags", url(repo), "refs/heads/" + project.baseBranch);

/** Moves the local base to GitHub's. Refuses when the local base has commits GitHub lacks. */
export async function pullBase(workspace: Workspace, project: Repo, repo: string) {
  await fetchBase(project, repo);
  await workspace.advance(project, (await git(project.repoPath, "rev-parse", "FETCH_HEAD")).trim());
}

export async function connect(workspace: Workspace, project: Repo, request: ConnectGithubRequest) {
  let repo = request.repo.replace(/^https:\/\/github\.com\//i, "").replace(/\.git$|\/$/i, "");
  if (!repo.includes("/")) repo = (await api<{ login: string }>("GET", "user")).login + "/" + repo;
  if (!/^[a-z\d][a-z\d-]*\/(?!\.+$)[\w.-]+$/i.test(repo)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Tên repo GitHub phải có dạng chu-so-huu/ten-repo.");
  }
  await workspace.init(project);
  const base = "refs/heads/" + project.baseBranch;
  await git(project.repoPath, "rev-parse", "--verify", base).catch(() => {
    throw failure(`Kho Git chưa có nhánh ${project.baseBranch}.`);
  });
  if (request.create) await gh(["repo", "create", repo, "--private"]);
  const found = await api<{ full_name: string; permissions?: { push?: boolean } }>("GET", "repos/" + repo);
  if (!found.permissions?.push) throw failure("Tài khoản GitHub đang đăng nhập không có quyền đẩy code lên " + repo + ".");
  repo = found.full_name;
  if ((await remote(project.repoPath, "ls-remote", url(repo), base)).trim()) {
    await fetchBase(project, repo);
    const theirs = (await git(project.repoPath, "rev-parse", "FETCH_HEAD")).trim();
    const common = (await git(project.repoPath, "merge-base", theirs, base).catch(() => "")).trim();
    if (common !== theirs) await workspace.advance(project, theirs);
  }
  await remote(project.repoPath, "push", url(repo), base + ":" + base);
  await git(project.repoPath, "remote", "get-url", "origin").catch(() => git(project.repoPath, "remote", "add", "origin", url(repo)));
  return repo;
}

/** Pushes the commit and makes sure one open pull request shows it. Safe to repeat. */
export async function publish(project: Repo, repo: string, task: Task, sha: string) {
  const branch = branchName(task);
  await remote(project.repoPath, "push", url(repo), sha + ":refs/heads/" + branch);
  const head = encodeURIComponent(repo.split("/")[0] + ":" + branch);
  const [open] = await api<Pull[]>("GET", `repos/${repo}/pulls?state=open&head=${head}`);
  const text = { title: plain(`${task.specId}: ${task.title}`).slice(0, 250), body: pullBody(task) };
  const pull = open ? await api<Pull>("PATCH", `repos/${repo}/pulls/${open.number}`, text)
    : await api<Pull>("POST", `repos/${repo}/pulls`, { ...text, head: branch, base: project.baseBranch });
  return { prNumber: pull.number, prUrl: pull.html_url, prState: "open" as const, prError: null };
}

/** GitHub does not let an account approve its own pull request, so the verdict is a review comment. */
export const review = (repo: string, number: number, body: string) =>
  api("POST", `repos/${repo}/pulls/${number}/reviews`, { event: "COMMENT", body });

export const pull = (repo: string, number: number) => api<Pull>("GET", `repos/${repo}/pulls/${number}`);

export async function mergePull(repo: string, number: number, sha: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return (await api<{ sha: string }>("PUT", `repos/${repo}/pulls/${number}/merge`, { sha, merge_method: "merge" })).sha;
    } catch (error) {
      // GitHub answers 405 or 409 for a few seconds while it works out whether a fresh push can merge.
      if (attempt >= 5 || !/HTTP 40[59]/.test(String(error))) throw error;
      await sleep(2000);
    }
  }
}
