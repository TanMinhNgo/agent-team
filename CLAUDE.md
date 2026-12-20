@AGENTS.md

## Claude's scope in this repo
- Claude owns `apps/web` (frontend) only. Do not edit backend packages owned by Codex; write needed changes in the report instead.
- Read `apps/web/AGENTS.md` (Next.js 16 notes) before writing web code; the docs live in `apps/web/node_modules/next/dist/docs/` or `node_modules/next/dist/docs/`.
- Import types from `@agent-team/shared`; it is consumed from `dist`, so run `npm run typecheck` (builds it) before `npm run dev`.
