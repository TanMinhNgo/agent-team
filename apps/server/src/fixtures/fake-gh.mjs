// Stands in for the GitHub CLI: bare repositories under ./remotes and pull requests in ./gh.json, both next to this script.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const db = join(dir, "gh.json");
const state = existsSync(db) ? JSON.parse(readFileSync(db, "utf8")) : { pulls: [], reviews: [] };
const args = process.argv.slice(2);
const bare = repo => join(dir, "remotes", repo + ".git");
const git = (repo, ...rest) => execFileSync("git", ["-C", bare(repo), "-c", "user.name=GitHub", "-c", "user.email=github@localhost", ...rest], { encoding: "utf8" }).trim();
const fail = message => { console.error("gh: " + message); process.exit(1); };
const reply = value => { writeFileSync(db, JSON.stringify(state)); console.log(JSON.stringify(value)); };

if (existsSync(join(dir, "offline"))) fail("error connecting to api.github.com");
if (args[0] === "repo") {
  if (existsSync(bare(args[2]))) fail("Name already exists on this account");
  mkdirSync(bare(args[2]), { recursive: true });
  git(args[2], "init", "--bare", "--initial-branch=main");
  reply({});
} else {
  const [, , method, path] = args;
  const input = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : {};
  const [, repo, rest = ""] = /^repos\/([^/]+\/[^/?]+)\/?(.*)$/.exec(path) ?? [];
  const view = pull => ({ ...pull, head: { sha: pull.merged ? pull.sha : git(repo, "rev-parse", "refs/heads/" + pull.branch) } });
  const pull = state.pulls.find(item => item.repo === repo && item.number === Number(/^pulls\/(\d+)/.exec(rest)?.[1]));
  if (path === "user") reply({ login: "tester" });
  else if (!existsSync(bare(repo))) fail("Not Found (HTTP 404)");
  else if (!rest) reply({ full_name: repo, permissions: { push: true } });
  else if (rest.startsWith("pulls?")) {
    const branch = new URLSearchParams(rest.slice(6)).get("head").split(":")[1];
    reply(state.pulls.filter(item => item.repo === repo && item.branch === branch && item.state === "open").map(view));
  } else if (method === "POST" && rest === "pulls") {
    const created = { repo, number: state.pulls.length + 1, state: "open", merged: false, merge_commit_sha: null,
      branch: input.head, base: input.base, title: input.title, body: input.body };
    created.html_url = `https://github.com/${repo}/pull/${created.number}`;
    state.pulls.push(created);
    reply(view(created));
  } else if (method === "POST") {
    state.reviews.push({ number: pull.number, body: input.body });
    reply({});
  } else if (method === "PUT") {
    const { sha } = view(pull).head;
    if (sha !== input.sha) fail("Head branch was modified (HTTP 409)");
    const base = "refs/heads/" + pull.base;
    const merged = git(repo, "commit-tree", git(repo, "merge-tree", "--write-tree", base, sha), "-p", git(repo, "rev-parse", base), "-p", sha, "-m", "Merge pull request");
    git(repo, "update-ref", base, merged);
    Object.assign(pull, { state: "closed", merged: true, merge_commit_sha: merged, sha });
    reply({ sha: merged, merged: true });
  } else {
    if (method === "PATCH") Object.assign(pull, input);
    reply(view(pull));
  }
}
