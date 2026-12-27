# Agent Team — rules for coding agents

System that orchestrates coding-agent CLIs (Claude Code, Codex, Cursor, Antigravity) through a web UI.
A Lead agent proposes a plan (task DAG + acceptance criteria); deterministic code runs it; the human approves plan and merges.

Explain things to the user in Vietnamese. Code, identifiers, comments and commit messages are in English.

## Ownership (two agents work in this repo)
| Area | Owner |
|---|---|
| `packages/shared`, `packages/core`, `packages/adapters`, `apps/server`, `scripts/` | **Codex** (backend) |
| `apps/web` | **Claude** (frontend) |
| Root config (`package.json`, `tsconfig*.json`, `vitest.config.ts`, `docker-compose.yml`, `config/`) | shared: change only when needed, say so in the report |

- Do not edit files owned by the other agent. If you need a change there, write it in your report.
- `packages/shared` is the FE↔BE contract: keep changes backward compatible, list every exported schema change in your report.

## Architecture (decided, do not change without asking)
- **Local-first modular monolith.** Server and runner run directly on the Windows host (they spawn CLIs). Only Postgres and Redis run in Docker.
- **Orchestrator is rule-based code, not an LLM.** The Lead only proposes `plan.json`, validated with Zod. Every state transition, retry and merge is decided by code.
- **Postgres is the source of truth; Redis/BullMQ is only the execution mechanism.** Losing Redis must be recoverable from the DB.
- **Ports & adapters:** the orchestrator knows only the `AgentRunner` interface; each CLI is one adapter.
- The CLI that does a task must not review that task.
- Hand-off through files: `.agent-tasks/<taskId>/brief.md | result.json | review.md`.
- 3-layer rules (global → role → project) are merged into `CLAUDE.md`, `AGENTS.md`, `GEMINI.md` inside each worktree.
- One git worktree + branch per task, short path such as `C:\agw\<taskId>`.
  Before each work run the host merges the base branch into it (conflict markers are left for the worker; `CONTACT.md` and `.gitignore` keep both sides) and installs npm dependencies. All worktrees of a project share one `COMPOSE_PROJECT_NAME`.
- **Never** use `--dangerously-skip-permissions` or `--yolo`. Permissions come from `config/roles.yaml` per role.
- Codex uses its OS sandbox for write restrictions and runs with network access disabled. Its shell remains available for file inspection. Bash commands listed in its prompt are instructions because the sandbox cannot enforce a per-command allowlist.
- Cursor uses a temporary worktree-local `.cursor/cli.json`. Agent Team preserves the original and excludes the generated policy from commits.
- **No LLM API calls.** Agents are invoked only via installed CLIs.

## Stack
- **npm workspaces only** (no pnpm/yarn). Internal deps use `"*"`, never `workspace:*`.
- TypeScript strict (`tsconfig.base.json`), Node 20+ (machine has Node 24), ESM (`"type": "module"`, NodeNext → relative imports need `.js`).
- `typescript` is pinned to `~5.9` everywhere (`tsc -b` with project references). Do not move to 7.x: it has no JS API, which breaks typescript-eslint.
- `apps/server`: NestJS REST and SSE (M2 Phase A), Drizzle ORM (node-postgres) and drizzle-kit.
- `apps/web`: Next.js 16 App Router + Tailwind 4. Realtime will be SSE.
- Postgres 17 + Drizzle. Redis 7 + BullMQ (BullMQ not installed until the worker milestone).
- Zod 4 for every shared schema. Vitest for tests.

## Layout
```
apps/web          Next.js (Claude)
apps/server       Drizzle schema + migrations (src/db/schema.ts, drizzle/), drizzle.config.ts reads ../../.env
packages/shared   Zod schemas + inferred types: Plan, TaskSpec, Result, Review, AgentEvent, RoleConfig, enums
packages/core     pure TS domain: state machine, DAG scheduler. NO dependency on NestJS, DB, Node APIs
packages/adapters AgentRunner interface, per-CLI adapters, shared stream-json parser, fixtures/ (real CLI output)
scripts/          spike-cli.ts and other dev scripts (run with tsx)
config/roles.yaml role → cli, reviewer cli, allowed tools
```

## Commands (run from repo root, PowerShell)
- `npm install` · `npm run infra:up` (docker compose up -d --wait) · `npm run db:generate` · `npm run db:migrate`
- `npm test` (vitest; tests import sibling packages from `src` via aliases in `vitest.config.ts`)
- `npm run typecheck` (`tsc -b`) · `npm run build` (`tsc -b` + `next build`) · `npm run spike`
- Install a dep into one package: `npm i <pkg> -w @agent-team/<name>`.
- npm 11 blocks install scripts by default (esbuild postinstall is skipped; tsx and drizzle-kit work anyway). If a package needs its script, say so instead of approving it silently.

## Domain
Task states: `draft → ready → running → verifying → reviewing → awaiting_approval → done`;
side branches `changes_requested → running`, `blocked` (waiting for deps), `paused` (CLI out of quota), `failed`.
When a CLI runs out of quota, the scheduler hands its paused, queued and starting tasks to another installed CLI (`nextCli` in `packages/core`),
keeping the worktree and attempt. A CLI that worked on a task never reviews it. With no candidate the task stays `paused` until the quota wait ends.
Each task has `max_attempts`; exceeding it → `failed` (needs a human).

Flow: idea → Lead writes plan.json → validate → ⏸ human approves plan → run tasks with no open deps → Dev → Verifier
(real test/lint/build, no LLM) → QA → ⏸ human approves → merge → unlock dependents.

A project can be connected to a GitHub repository (`projects.github`, "owner/name"). The host, never an agent, then pushes and opens pull requests
through the installed `gh` login (`apps/server/src/github.ts`): verified → push `agent/<specId>-<id>` and open or update one PR; each review → a PR comment;
human approval → merge the PR on GitHub, then fast-forward the local base. `syncGithub()` retries from the DB and finishes tasks whose PR was merged on GitHub.
The local base must never hold commits GitHub lacks; approval is refused until both agree. Never force-push. Without a repository, merges stay local.

Postgres tables: `projects`, `tasks`, `task_deps(task_id, depends_on_id)` with a no-self-dependency check,
`runs` (cli, session_id, pid, status, exit_code, log_path, error_kind), `events` (jsonb payload), `artifacts`, `approvals`.
`pgEnum` for statuses and cli. Indexes `tasks(status, project_id)` and `events(run_id, ts)`. Raw CLI NDJSON goes to files, not the DB.

BullMQ (later): queues `run-claude`(2), `run-codex`(2), `run-cursor`(1), `run-agy`(1), `verify`(2); `jobId = runId`;
on quota exhaustion `queue.pause()` then scheduled `resume()`; on boot reconcile DB vs Redis, orphaned `running` runs → task back to `ready`.

## CLIs on this machine (verify flags with `--help` before relying on them)
| CLI | Path | Headless | Output | Resume |
|---|---|---|---|---|
| Claude Code | `C:\Users\Admin\.local\bin\claude.exe` | `-p` | `--output-format stream-json --verbose` | `--resume <id>` |
| Codex | `C:\Users\Admin\AppData\Local\Programs\OpenAI\Codex\bin\codex.exe` | `exec` | `--json` | `exec resume` |
| Cursor | `C:\Users\Admin\AppData\Local\cursor-agent\agent.ps1` | `-p --trust` | `--output-format stream-json` | `--resume <id>` |
| Antigravity | `C:\Users\Admin\AppData\Local\agy\bin\agy.exe` | `-p` | `--output-format stream-json` | `--conversation <id>` |

Known traps:
- Cursor `agent` is a **PowerShell script**: spawn `powershell.exe -NoProfile -ExecutionPolicy Bypass -File <abs path> ...`. Always resolve absolute paths (the name `agent` is generic). Hooks imported from Claude Code can silently block every tool call — watch for `rejected` events.
- `agy`: a soft permission denial can exit 0 with a SUCCESS result, empty response, and nonempty denied_actions. Treat that outcome as rejected. In the spike prompt, require file tools and allow only npm test in the shell. It may print nothing when stdout is not a TTY → fall back to `node-pty` (`@lydell/node-pty` has Windows prebuilds; add it only if needed).
- `agy` headless waits for global MCP servers, which can open OAuth browser tabs. The child uses an isolated persistent profile with an empty MCP config. Run one Antigravity job at a time per profile and use distinct profiles for separate server instances.
- `codex` can emit `turn.completed` while inherited pipes stay open. Use `--ignore-user-config` with `-c windows.sandbox="elevated"` to preserve Windows workspace writes, and allow a short grace period before terminating the process tree.
- Long prompts go through stdin or a file, never argv (Windows quoting).

## Working rules
- Before coding a milestone: give a short plan (files + order) and wait for approval.
- Small steps. After each step run `npm test` and `npm run typecheck`, then commit.
- TDD for `packages/core`: write the failing test first, cover valid and invalid cases.
- Ask when something is ambiguous; do not guess.
- Commits: Conventional Commits, English subject and body, e.g. `feat(core): add task state machine`.
- Never commit `.env`. Keep `.env.example` in sync.
