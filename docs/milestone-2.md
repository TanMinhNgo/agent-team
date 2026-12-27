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
- Task actions: approve merge, request changes (note), retry a failed task, resume a paused task, stop a run, change the worker or reviewer CLI. All go through `transition()` in `packages/core`.
- Settings: roles (`config/roles.yaml`), concurrency per CLI, three rule layers.
- Status: queues per CLI, Postgres and Redis health.
- `GET /api/projects/:id/stream`: SSE that tells the page what changed.

## Security baseline
The server can start processes and write to disk, so any web page the user visits must not be able to reach it.
- Listen on 127.0.0.1 only. Check the `Host` header, and the `Origin` header on every state-changing request.
- Validate every body, param and query with Zod. Resolve and check repo paths. Never build shell strings from input.

## Phase A API contract

The backend is available at `http://127.0.0.1:4000/api`. The schemas and matching types below are exported by `@agent-team/shared`. Set `SERVER_PORT` or `WEB_ORIGIN` in `.env` when using different local ports. Browser writes must send the configured origin, which defaults to `http://localhost:3000`, and use JSON when sending a body. Server-side fetches that write must forward that origin explicitly. Every route uses an empty query schema. Routes with `EmptyRequest` accept an omitted body or `{}`.

| Method | Path under `/api` | Request body | Success | Additional error codes |
|---|---|---|---|---|
| GET | `/projects` | `EmptyRequest` | 200 `ProjectList` | |
| POST | `/projects` | `CreateProjectRequest` | 201 `ProjectSummary` | `INVALID_REPO_PATH` |
| GET | `/projects/:id` | `EmptyRequest` | 200 `ProjectDetail` | `NOT_FOUND` |
| POST | `/projects/:id/github` | `ConnectGithubRequest` | 200 `ProjectDetail` | `NOT_FOUND`, `CONFLICT` |
| GET | `/projects/:id/plan` | `EmptyRequest` | 200 `ProjectPlan` | `NOT_FOUND` |
| POST | `/projects/:id/plan` | `SubmitPlanRequest` | 201 `ProjectPlan` | `NOT_FOUND`, `CONFLICT`, `INVALID_PLAN` |
| PATCH | `/projects/:id/plan/tasks/:taskId` | `EditPlanTaskRequest` | 200 `ProjectPlan` | `NOT_FOUND`, `CONFLICT`, `INVALID_PLAN` |
| POST | `/projects/:id/plan/approve` | `EmptyRequest` | 200 `ProjectSummary` | `NOT_FOUND`, `CONFLICT`, `INVALID_PLAN` |
| POST | `/projects/:id/plan/ask-lead` | `AskLeadRequest` with optional `note` | 200 `ProjectSummary` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/approve` | `EmptyRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/request-changes` | `RequestChangesRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/retry` | `EmptyRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/resume` | `EmptyRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/reassign` | `ReassignTaskRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| POST | `/projects/:id/tasks/:taskId/stop` | `StopRunRequest` | 200 `TaskView` | `NOT_FOUND`, `CONFLICT` |
| GET | `/projects/:id/stream` | `EmptyRequest` | 200 SSE `ProjectStreamMessage` | `NOT_FOUND` |
| GET | `/settings` | `EmptyRequest` | 200 `SettingsView` | |
| PUT | `/settings/roles` | `SettingsRoles` | 200 `SettingsRoles` | |
| PUT | `/settings/concurrency` | `CliConcurrency` | 200 `CliConcurrency` | |
| PUT | `/settings/rules/:layer` | `RuleContent` | 200 `RuleContent` | |
| GET | `/status` | `EmptyRequest` | 200 `StatusView` | |

Path parameters use `ProjectParams`, `TaskParams` or `RuleParams` as appropriate. Error responses use `ApiErrorResponse` with `code`, `message` and optional `issues`. Any route can return `BAD_HOST` or `BAD_ORIGIN` (403), `VALIDATION_ERROR` (400), `BODY_TOO_LARGE` (413) or `INTERNAL_ERROR` (500). Additional route errors are `INVALID_REPO_PATH` (400), `NOT_FOUND` (404), `CONFLICT` (409) and `INVALID_PLAN` (422).

### Web integration

- Projects start in `planning`. A plan submitted through the REST API moves the project to `plan_review`. Plan approval moves it to `running` with root tasks ready and dependent tasks blocked. Asking the Lead again returns it to `planning`. Hide the prior draft while waiting for its replacement. The plan endpoint returns 404 in this phase.
- Use `TaskView.id` (UUID) for task URLs, task detail dependencies and feed links. Use `TaskView.specId` for display labels and to match `ProjectPlan.tasks[].id`. Dependencies in the plan payload reference its own spec IDs. Pass the selected `RunView.id` in the stop body.
- Render timestamps from ISO UTC strings. Task detail includes the latest 100 run events across the project, the latest 100 activity items and optional checks, files and review evidence. CLI queue counts in `/status` come from recorded runs. Postgres and Redis health are reported independently.
- EventSource uses its default `message` handler. Parse each JSON frame with `ProjectStreamMessage`. The frames carry `connected` with `projectId`, `heartbeat` with `ts` every 15 seconds, `project.updated` with `projectId`, or `task.updated` with `projectId` and `taskId`. Refetch the current project when connecting or receiving an update. Refetch the plan too if its screen is open. The in-process stream delivers invalidation messages without replay.
- `CreateProjectRequest.github` and `POST /projects/:id/github` connect a repository and push the base branch. `create: true` makes a private one. `ProjectSummary.github` holds "owner/name". `TaskView.pr` is the task's pull request; `TaskView.prError` says why the last sync with GitHub failed, and the server retries every 30 seconds. All four fields are optional.
- Settings writes replace one validated file at a time. Roles live in `config/roles.yaml`, concurrency in `config/concurrency.yaml`, and rule text in `config/rules/{global,role,project}.md`.
- CLI execution, verifier work, merge and queue scheduling attach to the Phase B execution port. In Phase A, task approval records the decision and updates the task and dependency states.

### Local verification

Run `npm run infra:up`, `npm run db:migrate` and `npm run dev:server` from the repository root. Use `npm test` for unit tests and `npm run test:integration` for REST, SSE and Postgres checks. Integration creates and migrates `agent_team_test` on the local Postgres instance configured in `.env`.

## Phase B execution

- Run `npm test`, `npm run typecheck` and `npm run test:integration` from the repo root. Integration uses fake CLI executables, temporary repositories, ephemeral HTTP ports and a unique Redis prefix. Apply the Phase B migration to the database selected for a manual test before starting `npm run dev:server`.
- Set `AGENT_WORKTREE_ROOT` to an absolute path to override the worktree location. The default is `C:\agw` on Windows. For an isolated run, set `AGENT_BULLMQ_PREFIX` to a value other than the default `agent-team`. Each CLI can be selected by its absolute `<CLI>_CLI_PATH` override. Raw output streams are saved under `logs/`.
- `TaskView.verifierRun` is optional. Its run ID can be passed to the existing stop endpoint while the verifier is queued or running. The existing `runs` array keeps the work and review entries.
- Claude uses a tool allowlist. Codex uses its OS sandbox with networking disabled and receives shell command restrictions in its prompt. Cursor uses a generated worktree policy and enters ask mode for read-only runs. Antigravity uses sandboxed accept-edits or read-only plan mode.
- Antigravity uses one persistent profile per server. Set `AGY_PROFILE_DIR` to override the `agy-profile` directory under the worktree root. Keep separate profiles for concurrent server instances. Each server runs one Antigravity job at a time.
- Set `AGENT_WORK_TIMEOUT_MS` or `AGENT_READ_TIMEOUT_MS` to override the default 30-minute work and 10-minute Lead/review timeouts. The verifier has its own 15-minute timeout.

## Phase C: end-to-end result (2026-12-26)

Two small projects went through the whole loop with the real CLIs, on a separate database (`agent_team_e2e`) and a scratch repository.

| Project | Lead | Work / review | Result |
|---|---|---|---|
| VND library, new repo, 3 tasks | Claude | Codex, Claude and Cursor worked, each reviewed by another CLI | 3/3 merged, including one change request |
| README for that library, existing repo, 1 task | Codex | Antigravity / Cursor | 1/1 merged, 8/8 criteria met |

All four CLIs have now done real work, and Claude, Codex and Cursor have done real reviews. The runs also covered:
- a server stop in the middle of a Lead run. The run is closed as interrupted and waits for a person to ask again;
- a new plan requested with a note, which the Lead turned into an extra criterion;
- approval refused while the base checkout had uncommitted changes.

Bugs found and fixed: runs marked failed after a recovered network error, reviewers not seeing change requests, verifier errors missing from the next attempt, merged worktrees kept because of extra hand-off notes, and a board that said the Lead was planning after it had stopped.

Not covered by a real run: quota exhaustion with handover to another CLI or automatic resume, two CLIs working at the same time, merge conflicts, and Antigravity as a reviewer. Quota handover, quota resume and merge conflicts are covered by integration tests with fake CLIs.
