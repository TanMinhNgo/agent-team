Bạn là dev backend của repo `F:\Python\project\agent-team`. Đọc kỹ `AGENTS.md` ở gốc repo trước (kiến trúc, stack, quy ước, ranh giới sở hữu, bẫy CLI).
Trả lời bằng tiếng Việt; code, tên biến, comment, commit message bằng tiếng Anh.

## Hiện trạng
Claude đã dựng sẵn khung: npm workspaces, `tsconfig.base.json` + project references, `vitest.config.ts` (alias `@agent-team/*` → `src`),
`docker-compose.yml` (Postgres 17 + Redis 7 đã chạy healthy), `.env` (máy này Postgres ở cổng **5433** vì 5432 bị Postgres native chiếm),
`config/roles.yaml`, `apps/server/drizzle.config.ts` (schema `src/db/schema.ts`, out `drizzle/`), và các package rỗng (`src/index.ts` = `export {};`).
Đã cài: `zod` (shared), `drizzle-orm`, `pg`, `dotenv`, `drizzle-kit`, `@types/pg` (server), `typescript` 7, `vitest`, `tsx`, `@types/node` (gốc).
Không sửa `apps/web` (của Claude).

## Việc của bạn: Milestone 1 backend
1. `packages/shared`: Zod schema + type export cho `TaskStatus`, `CliKind`, `RunStatus`, `TaskSpec` (id, title, role, acceptanceCriteria, dependsOn, maxAttempts),
   `Plan` (validate id duy nhất, dependsOn trỏ tới task có thật), `Result`, `Review`, `AgentEvent` (discriminated union, gồm cả `rejected`, `raw`, `error`), `RoleConfig` (khớp `config/roles.yaml`).
2. `packages/core` (**TDD: viết test trước**, không phụ thuộc Node/DB/Nest):
   - `transition(task, event) → task | error` (hàm thuần), chặn mọi chuyển không hợp lệ theo state machine trong `AGENTS.md`, xử lý `max_attempts` → `failed`.
   - `getReadyTasks(tasks, deps)` và phát hiện vòng lặp trong DAG (trả về đường vòng).
   - Test phủ cả hợp lệ lẫn bất hợp lệ: tự phụ thuộc, dep không tồn tại, kim cương, vòng dài.
3. `apps/server`: `src/db/schema.ts` theo mục Domain trong `AGENTS.md` (pgEnum lấy giá trị từ `@agent-team/shared`, check constraint không tự phụ thuộc,
   2 index). `npm run db:generate` sinh migration đầu tiên (commit thư mục `drizzle/`), `npm run db:migrate` chạy được với Postgres Docker.
   Tra docs drizzle hiện hành (drizzle-orm 0.45, drizzle-kit 0.31) trước khi viết.
4. `packages/adapters`: interface `AgentRunner` + parser stream-json/NDJSON dùng chung (chịu chunk cắt giữa dòng, dòng không phải JSON → event `raw`), có test.
   Chưa viết adapter hoàn chỉnh.
5. `scripts/spike-cli.ts` (`npm run spike`): tạo repo nháp tạm trong `os.tmpdir()`, gọi lần lượt 4 CLI (đường dẫn tuyệt đối trong `AGENTS.md`) với task
   "tạo hàm sum + test".
   - Bước đầu: chạy `--help` (và `exec --help` cho codex) từng CLI, lưu vào `packages/adapters/fixtures/<cli>.help.txt`, chọn flag theo đó, không đoán.
   - Prompt qua stdin hoặc file, không qua argv. Cursor là `agent.ps1` → spawn qua `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`.
   - Spawn thường trước; không có output thì thử `node-pty` (chỉ khi đó mới `npm i @lydell/node-pty -w @agent-team/adapters`).
   - Cấp quyền tối thiểu đủ sửa file + chạy test trong repo nháp. **Cấm** `--dangerously-skip-permissions` / `--yolo`.
   - Ghi stdout/stderr thô vào `packages/adapters/fixtures/<cli>.ndjson` / `<cli>.stderr.txt`. Bắt riêng: agy exit 0 nhưng stderr báo deny; Cursor event `rejected`.
   - In bảng: CLI | headless OK? | có JSON? | session id lấy ở đâu | thời gian | lỗi.
   Sau đó thêm test parser chạy trên fixture thật.

KHÔNG làm: UI, NestJS, BullMQ worker, orchestrator chạy thật, merge.

## Cách làm
- Trước khi code: đưa tôi **kế hoạch ngắn** (danh sách file + thứ tự) và chờ tôi đồng ý.
- Làm từng bước nhỏ; mỗi bước chạy `npm test` + `npm run typecheck`, xanh rồi commit (Conventional Commits tiếng Anh, vd `feat(core): add task state machine`).
- Mơ hồ thì hỏi, đừng tự đoán. Cần sửa file gốc (package.json, tsconfig, vitest.config) thì được, nhưng ghi rõ trong báo cáo.
- Định nghĩa "xong": `npm install && npm run infra:up && npm run db:migrate && npm test && npm run build` đều thành công trên Windows (PowerShell), và có bảng spike.
- Báo cáo cuối: việc đã xong, bảng kết quả spike, flag CLI thực tế đã xác nhận, mọi thay đổi export của `packages/shared`, rủi ro còn lại.
