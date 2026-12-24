# Milestone 2: from mock UI to a working loop

Goal: create a project in the web UI, get a plan from the Lead CLI, approve it, watch agents work, approve a merge.
AGENTS.md stays the source for architecture and rules. This file only says who does what, in which order.

| Phase | Owner | Outcome |
|---|---|---|
| A. API | Codex | NestJS server, REST + SSE over Postgres, API contract in `packages/shared`. Nothing executes yet. |
| A'. Web on the API | Claude | `apps/web` reads and writes through the contract; `lib/mock.ts` is deleted. |
| B. Execution | Codex | Four `AgentRunner` adapters, BullMQ workers, orchestrator, worktrees, verifier, review, merge. |
| C. End-to-end | Claude + Codex | One small real project through the whole loop. |

## Phase A: what the web needs

The screens in `apps/web` define the data. Read `apps/web/src/lib/mock.ts` for the shape they consume.

- Projects: list with status counts; detail with tasks, deps, runs, latest events; create (name, idea, constraints, repo path, new or existing repo, base branch, lead CLI, limits).
- Plan: read, edit while under review (role, CLI, reviewer, goal, criteria, max attempts), approve, ask the Lead again. Approval is refused if the plan is invalid.
- Task actions: approve merge, request changes (note), retry a failed task, resume a paused task, stop a run. All go through `transition()` in `packages/core`.
- Settings: roles (`config/roles.yaml`), concurrency per CLI, three rule layers.
- Status: queues per CLI, Postgres and Redis health.
- `GET /api/projects/:id/stream`: SSE that tells the page what changed.

## Security baseline
The server can start processes and write to disk, so any web page the user visits must not be able to reach it.
- Listen on 127.0.0.1 only. Check the `Host` header, and the `Origin` header on every state-changing request.
- Validate every body, param and query with Zod. Resolve and check repo paths. Never build shell strings from input.

## Open points
- `failed` has no way out in `packages/core`; add a human-only `retry` event (back to `ready`, attempts reset).
