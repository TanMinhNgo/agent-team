// shortcut: local types + fake data until @agent-team/shared schemas and the server API exist (M2).

export type TaskStatus =
  | "draft" | "ready" | "running" | "verifying" | "reviewing" | "awaiting_approval" | "done"
  | "changes_requested" | "blocked" | "paused" | "failed";

export type Cli = "claude" | "codex" | "cursor" | "agy";
export const CLIS: Cli[] = ["claude", "codex", "cursor", "agy"];
export const ROLES = ["lead", "dev-be", "dev-fe", "qa", "devops"] as const;

export type DiffLine = { kind: "+" | "-" | " " | "@"; a?: number; b?: number; code: string };
export type TaskEvent = { t: string; kind: "init" | "read" | "edit" | "bash" | "result" | "error" | "system"; text: string };

export type Task = {
  id: string;
  title: string;
  goal: string;
  role: string;
  cli: Cli;
  reviewer: Cli;
  status: TaskStatus;
  dependsOn: string[];
  attempts: number;
  maxAttempts: number;
  criteria: { text: string; met: boolean | null; proof?: string }[];
  checks: { name: "test" | "lint" | "build"; ok: boolean; detail: string }[];
  runs: { kind: "work" | "review"; cli: Cli; attempt: number; startedAt: string; status: "ok" | "failed" | "running" | "paused"; took: string }[];
  files: { path: string; add: number; del: number; lines?: DiffLine[] }[];
  events: TaskEvent[];
  review?: { pass: boolean; comments: { where: string; text: string; blocking: boolean }[] };
  branch?: string;
  session?: string;
  mergedSha?: string;
  note?: string;
};

export type Project = {
  id: string;
  name: string;
  idea: string;
  phase: "plan_review" | "running";
  base: string;
  started: string;
  lead: string;
  leadNotes: string[];
  feed: { t: string; task: string; text: string; tone: "green" | "amber" | "red" | "blue" }[];
  tasks: Task[];
};

export type Queue = { cli: Cli | "verify"; capacity: number; busy: string[]; waiting?: string; paused?: string };

export const queues: Queue[] = [
  { cli: "claude", capacity: 2, busy: [] },
  { cli: "codex", capacity: 2, busy: ["T3"], waiting: "T8 chờ chỗ trống" },
  { cli: "cursor", capacity: 1, busy: [] },
  { cli: "agy", capacity: 1, busy: [], paused: "Hết quota, mở lại lúc 14:00" },
  { cli: "verify", capacity: 2, busy: [] },
];

const t = (o: Partial<Task> & Pick<Task, "id" | "title" | "role" | "cli" | "reviewer" | "status">): Task => ({
  goal: "", dependsOn: [], attempts: 0, maxAttempts: 3, criteria: [], checks: [], runs: [], files: [], events: [], ...o,
});

const booksDiff: DiffLine[] = [
  { kind: "@", code: "@@ -1,8 +1,22 @@" },
  { kind: " ", a: 1, b: 1, code: "import type { FastifyInstance } from 'fastify';" },
  { kind: "-", a: 2, code: "import { listBooks } from '../db/queries/books.js';" },
  { kind: "+", b: 2, code: "import { findBook, listBooks } from '../db/queries/books.js';" },
  { kind: "+", b: 3, code: "import { z } from 'zod';" },
  { kind: " ", a: 3, b: 4, code: "" },
  { kind: "+", b: 5, code: "const Query = z.object({" },
  { kind: "+", b: 6, code: "  page: z.coerce.number().int().min(1).default(1)," },
  { kind: "+", b: 7, code: "  pageSize: z.coerce.number().int().min(1).default(20)," },
  { kind: "+", b: 8, code: "  genre: z.string().optional()," },
  { kind: "+", b: 9, code: "});" },
  { kind: " ", a: 4, b: 10, code: "" },
  { kind: " ", a: 5, b: 11, code: "export async function booksRoutes(app: FastifyInstance) {" },
  { kind: "-", a: 6, code: "  app.get('/books', async () => listBooks());" },
  { kind: "+", b: 12, code: "  app.get('/books', async (req) => listBooks(Query.parse(req.query)));" },
  { kind: "+", b: 13, code: "" },
  { kind: "+", b: 14, code: "  app.get('/books/:id', async (req, reply) => {" },
  { kind: "+", b: 15, code: "    const book = await findBook(req.params.id);" },
  { kind: "+", b: 16, code: "    if (!book) return reply.code(404).send({ message: 'Không tìm thấy sách' });" },
  { kind: "+", b: 17, code: "    return book;" },
  { kind: "+", b: 18, code: "  });" },
  { kind: " ", a: 7, b: 19, code: "}" },
];

export const projects: Project[] = [
  {
    id: "bookshop",
    name: "Cửa hàng sách mini",
    idea: "Trang bán sách nhỏ: danh mục, giỏ hàng, thanh toán giả lập, chạy được bằng docker compose.",
    phase: "running",
    base: "main",
    started: "Hôm nay 09:10, đã chạy 58 phút",
    lead: "claude, plan 8 task",
    leadNotes: [
      "Tách API danh mục và giỏ hàng để chạy song song sau T1.",
      "Giả định thanh toán chỉ là mock, không lưu thông tin thẻ.",
      "Trang quản trị để sau, chưa có trong plan này.",
    ],
    feed: [
      { t: "10:08", task: "T3", text: "codex chạy npm test lần 2", tone: "amber" },
      { t: "10:05", task: "T3", text: "Bắt đầu lần 2 sau khi test lần 1 lỗi", tone: "amber" },
      { t: "10:02", task: "T8", text: "Bạn yêu cầu sửa: chặn thanh toán giỏ trống", tone: "red" },
      { t: "10:01", task: "T8", text: "claude review: chưa đạt 1 tiêu chí", tone: "red" },
      { t: "09:59", task: "T2", text: "claude review đạt, chờ bạn duyệt merge", tone: "blue" },
      { t: "09:52", task: "T2", text: "Kiểm chứng đạt: test, lint, build", tone: "green" },
      { t: "09:41", task: "T3", text: "Test lỗi 2/11, quay lại bước làm", tone: "red" },
      { t: "09:24", task: "T1", text: "Đã merge vào main, mở khoá T2, T3", tone: "green" },
      { t: "09:15", task: "T6", text: "agy hết quota, hàng run-agy tạm dừng", tone: "amber" },
    ],
    tasks: [
      t({
        id: "T1", title: "Schema sách và đơn hàng", goal: "Tạo schema Postgres cho sách, đơn hàng, dòng đơn hàng và migration đầu tiên.",
        role: "dev-be", cli: "codex", reviewer: "claude", status: "done", attempts: 1,
        criteria: [{ text: "Bảng books, orders, order_items có khoá ngoại", met: true }, { text: "Migration chạy được trên DB trống", met: true }],
        checks: [{ name: "test", ok: true, detail: "6 test, 4s" }, { name: "lint", ok: true, detail: "2s" }, { name: "build", ok: true, detail: "9s" }],
        runs: [{ kind: "work", cli: "codex", attempt: 1, startedAt: "09:12", status: "ok", took: "7 phút" }, { kind: "review", cli: "claude", attempt: 1, startedAt: "09:20", status: "ok", took: "2 phút" }],
        files: [{ path: "drizzle/0000_init.sql", add: 48, del: 0 }, { path: "src/db/schema.ts", add: 61, del: 0 }, { path: "src/db/schema.test.ts", add: 34, del: 0 }],
        events: [{ t: "09:12:03", kind: "init", text: "session 6f1c…a2" }, { t: "09:12:40", kind: "edit", text: "src/db/schema.ts" }, { t: "09:18:02", kind: "bash", text: "npm test, exit 0" }, { t: "09:19:10", kind: "result", text: "result.json đã ghi" }],
        review: { pass: true, comments: [{ where: "src/db/schema.ts:22", text: "Nên thêm index cho orders.created_at nếu sau này lọc theo ngày.", blocking: false }] },
        branch: "task/T1-schema", session: "6f1c9e…a2", mergedSha: "a91f3c2",
      }),
      t({
        id: "T6", title: "Dockerfile và CI", goal: "Đóng gói web và api, viết docker compose và workflow CI chạy test.",
        role: "devops", cli: "agy", reviewer: "codex", status: "paused", attempts: 1,
        criteria: [{ text: "docker compose up chạy cả web và api", met: null }, { text: "CI chạy test trên mỗi push", met: null }],
        runs: [{ kind: "work", cli: "agy", attempt: 1, startedAt: "09:14", status: "paused", took: "1 phút" }],
        events: [{ t: "09:14:05", kind: "init", text: "conversation 2b7d…" }, { t: "09:15:11", kind: "error", text: "stderr: quota exceeded for model" }, { t: "09:15:11", kind: "system", text: "exit 0 nhưng stderr báo lỗi, đánh dấu paused" }],
        note: "Antigravity hết quota. Hàng run-agy tự mở lại lúc 14:00, task chạy tiếp từ đầu lượt.",
        branch: "task/T6-docker", session: "2b7d41…",
      }),
      t({
        id: "T2", title: "API danh mục sách", goal: "Viết GET /books và GET /books/:id, có phân trang và lọc theo thể loại.",
        role: "dev-be", cli: "codex", reviewer: "claude", status: "awaiting_approval", dependsOn: ["T1"], attempts: 1,
        criteria: [
          { text: "GET /books hỗ trợ phân trang và lọc theo thể loại", met: true, proof: "books.test.ts: pages results, filters by genre" },
          { text: "Trả 404 có thông báo khi không thấy sách", met: true, proof: "books.test.ts: returns 404 with a message" },
          { text: "Có test cho cả trường hợp lỗi", met: true, proof: "14 test, 5 test trường hợp lỗi" },
        ],
        checks: [{ name: "test", ok: true, detail: "14 test, 6s" }, { name: "lint", ok: true, detail: "2s" }, { name: "build", ok: true, detail: "11s" }],
        runs: [{ kind: "work", cli: "codex", attempt: 1, startedAt: "09:31", status: "ok", took: "19 phút" }, { kind: "review", cli: "claude", attempt: 1, startedAt: "09:55", status: "ok", took: "4 phút" }],
        files: [
          { path: "src/routes/books.ts", add: 96, del: 4, lines: booksDiff },
          { path: "src/routes/books.test.ts", add: 118, del: 0, lines: [
            { kind: "@", code: "@@ -0,0 +1,118 @@" },
            { kind: "+", b: 1, code: "describe('GET /books', () => {" },
            { kind: "+", b: 2, code: "  it('pages results', async () => {" },
            { kind: "+", b: 3, code: "    const res = await app.inject('/books?page=2&pageSize=5');" },
            { kind: "+", b: 4, code: "    expect(res.json().items).toHaveLength(5);" },
            { kind: "+", b: 5, code: "  });" },
            { kind: "+", b: 6, code: "  it('returns 404 with a message', async () => {" },
            { kind: "+", b: 7, code: "    const res = await app.inject('/books/missing');" },
            { kind: "+", b: 8, code: "    expect(res.statusCode).toBe(404);" },
            { kind: "+", b: 9, code: "  });" },
            { kind: "+", b: 10, code: "});" },
          ] },
          { path: "src/db/queries/books.ts", add: 42, del: 3, lines: [
            { kind: "@", code: "@@ -4,6 +4,9 @@" },
            { kind: "-", a: 4, code: "export const listBooks = () => db.select().from(books);" },
            { kind: "+", b: 4, code: "export async function listBooks({ page, pageSize, genre }: ListArgs) {" },
            { kind: "+", b: 5, code: "  const where = genre ? eq(books.genre, genre) : undefined;" },
            { kind: "+", b: 6, code: "  return db.select().from(books).where(where).limit(pageSize).offset((page - 1) * pageSize);" },
            { kind: "+", b: 7, code: "}" },
          ] },
          { path: "src/app.ts", add: 3, del: 1, lines: [
            { kind: "@", code: "@@ -10,4 +10,5 @@" },
            { kind: " ", a: 10, b: 10, code: "app.register(healthRoutes);" },
            { kind: "+", b: 11, code: "app.register(booksRoutes);" },
          ] },
        ],
        events: [
          { t: "09:31:02", kind: "init", text: "codex exec --json, session 3e88d0…c1, cwd C:\\agw\\T2" },
          { t: "09:31:05", kind: "read", text: ".agent-tasks/T2/brief.md" },
          { t: "09:31:09", kind: "read", text: "AGENTS.md (rule 3 tầng đã ghép)" },
          { t: "09:33:40", kind: "edit", text: "src/routes/books.ts" },
          { t: "09:36:02", kind: "edit", text: "src/db/queries/books.ts" },
          { t: "09:41:12", kind: "edit", text: "src/routes/books.test.ts" },
          { t: "09:44:51", kind: "bash", text: "npm test, 2 failed: thiếu đăng ký route" },
          { t: "09:45:30", kind: "edit", text: "src/app.ts" },
          { t: "09:46:30", kind: "bash", text: "npm test, 14 passed" },
          { t: "09:49:58", kind: "result", text: "result.json đã ghi, exit 0" },
        ],
        review: { pass: true, comments: [
          { where: "src/routes/books.ts:7", text: "pageSize nên giới hạn tối đa 50 để tránh truy vấn quá lớn.", blocking: false },
          { where: "src/routes/books.test.ts:88", text: "Thiếu test thể loại không tồn tại. Không chặn merge.", blocking: false },
        ] },
        branch: "task/T2-books-api", session: "3e88d0…c1",
      }),
      t({
        id: "T3", title: "API giỏ hàng", goal: "Giỏ hàng theo phiên: thêm, bớt, xoá sản phẩm, tính tổng tiền.",
        role: "dev-be", cli: "codex", reviewer: "claude", status: "running", dependsOn: ["T1"], attempts: 2,
        criteria: [{ text: "Thêm, bớt, xoá sản phẩm trong giỏ", met: null }, { text: "Giỏ gắn với phiên, không cần đăng nhập", met: null }],
        checks: [{ name: "test", ok: false, detail: "2 lỗi / 11, lần 1" }],
        runs: [{ kind: "work", cli: "codex", attempt: 1, startedAt: "09:33", status: "failed", took: "8 phút" }, { kind: "work", cli: "codex", attempt: 2, startedAt: "10:05", status: "running", took: "3 phút" }],
        files: [{ path: "src/routes/cart.ts", add: 71, del: 12 }, { path: "src/routes/cart.test.ts", add: 64, del: 2 }],
        events: [{ t: "10:05:01", kind: "init", text: "resume session 91aa…07" }, { t: "10:05:04", kind: "read", text: ".agent-tasks/T3/review.md" }, { t: "10:06:20", kind: "edit", text: "src/routes/cart.ts: sửa remove()" }, { t: "10:08:11", kind: "bash", text: "npm test đang chạy…" }],
        branch: "task/T3-cart-api", session: "91aa2b…07",
      }),
      t({ id: "T4", title: "Trang danh mục", goal: "Trang lưới sách dùng API T2.", role: "dev-fe", cli: "claude", reviewer: "codex", status: "blocked", dependsOn: ["T2"],
        criteria: [{ text: "Lưới sách, lọc thể loại, phân trang", met: null }, { text: "Hiển thị trạng thái rỗng và lỗi", met: null }] }),
      t({ id: "T5", title: "Trang giỏ hàng", goal: "Trang giỏ hàng dùng API T3.", role: "dev-fe", cli: "claude", reviewer: "codex", status: "blocked", dependsOn: ["T3"],
        criteria: [{ text: "Sửa số lượng, xoá, hiển thị tổng tiền", met: null }] }),
      t({
        id: "T8", title: "Thanh toán giả lập", goal: "POST /checkout tạo đơn từ giỏ, không gọi cổng thanh toán thật.",
        role: "dev-be", cli: "codex", reviewer: "claude", status: "changes_requested", dependsOn: ["T3"], attempts: 1,
        criteria: [{ text: "POST /checkout tạo đơn và xoá giỏ", met: true }, { text: "Không cho thanh toán giỏ trống", met: false }],
        checks: [{ name: "test", ok: true, detail: "9 test, 5s" }, { name: "lint", ok: true, detail: "2s" }, { name: "build", ok: true, detail: "10s" }],
        runs: [{ kind: "work", cli: "codex", attempt: 1, startedAt: "09:40", status: "ok", took: "15 phút" }, { kind: "review", cli: "claude", attempt: 1, startedAt: "09:58", status: "ok", took: "3 phút" }],
        files: [{ path: "src/routes/checkout.ts", add: 58, del: 0 }, { path: "src/routes/checkout.test.ts", add: 47, del: 0 }],
        events: [{ t: "09:40:02", kind: "init", text: "session c2f0…19" }, { t: "09:51:44", kind: "bash", text: "npm test, 9 passed" }, { t: "09:55:02", kind: "result", text: "result.json đã ghi" }],
        review: { pass: false, comments: [
          { where: "src/routes/checkout.ts:17", text: "Giỏ trống vẫn tạo đơn 0đ. Trả 400 với thông báo rõ ràng.", blocking: true },
          { where: "src/routes/checkout.test.ts", text: "Thêm test cho giỏ trống.", blocking: true },
        ] },
        note: "Bạn yêu cầu sửa: chặn thanh toán khi giỏ trống. Chạy lại khi hàng run-codex còn chỗ.",
        branch: "task/T8-checkout", session: "c2f0e7…19",
      }),
      t({ id: "T7", title: "Test end-to-end luồng mua", goal: "Kịch bản Playwright cho luồng chọn sách tới thanh toán.", role: "qa", cli: "cursor", reviewer: "claude",
        status: "blocked", dependsOn: ["T4", "T5"], maxAttempts: 2,
        criteria: [{ text: "Chọn sách, thêm giỏ, thanh toán thành công", met: null }, { text: "Chạy được trong CI", met: null }] }),
    ],
  },
  {
    id: "notes",
    name: "CLI ghi chú nhanh",
    idea: "Công cụ dòng lệnh lưu ghi chú vào SQLite, tìm kiếm full-text.",
    phase: "plan_review",
    base: "main",
    started: "Chưa chạy",
    lead: "claude, plan 4 task",
    leadNotes: ["Dùng FTS5 của SQLite, không cần dịch vụ tìm kiếm riêng.", "Lệnh edit và delete để plan sau."],
    feed: [{ t: "10:12", task: "Lead", text: "claude gửi plan 4 task, chờ bạn duyệt", tone: "blue" }],
    tasks: [
      t({ id: "N1", title: "Lưu trữ SQLite", goal: "Tạo DB và migration khi chạy lần đầu.", role: "dev-be", cli: "codex", reviewer: "claude", status: "draft",
        criteria: [{ text: "Tạo DB khi chạy lần đầu", met: null }, { text: "Có migration đánh số", met: null }] }),
      t({ id: "N2", title: "Lệnh add và list", goal: "notes add và notes list.", role: "dev-be", cli: "codex", reviewer: "claude", status: "draft", dependsOn: ["N1"],
        criteria: [{ text: "notes add in ra id của ghi chú", met: null }] }),
      t({ id: "N3", title: "Tìm kiếm full-text", goal: "notes search dùng FTS5.", role: "dev-be", cli: "claude", reviewer: "codex", status: "draft", dependsOn: ["N1"],
        criteria: [{ text: "notes search xếp kết quả theo độ khớp", met: null }] }),
      t({ id: "N4", title: "Test tích hợp", goal: "Chạy cả 3 lệnh trên DB tạm.", role: "qa", cli: "cursor", reviewer: "cursor", status: "draft", dependsOn: ["N2", "N3"], maxAttempts: 2,
        criteria: [{ text: "Cả 3 lệnh chạy đúng trên DB tạm", met: null }] }),
    ],
  },
];

export const getProject = (id: string) => projects.find((p) => p.id === id);

export const cliConfigs = [
  { cli: "claude" as Cli, path: "C:\\Users\\Admin\\.local\\bin\\claude.exe", version: "2.4.1", headless: "-p --output-format stream-json --verbose", resume: "--resume <id>", state: "ok" as const, label: "Sẵn sàng", concurrency: 2 },
  { cli: "codex" as Cli, path: "C:\\Users\\Admin\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe", version: "0.61.0", headless: "exec --json", resume: "exec resume <id>", state: "ok" as const, label: "1/2 đang chạy", concurrency: 2 },
  { cli: "cursor" as Cli, path: "C:\\Users\\Admin\\AppData\\Local\\cursor-agent\\agent.ps1", version: "2026.11", headless: "-p --force --output-format stream-json", resume: "--resume <id>", state: "warn" as const, label: "Sẵn sàng", concurrency: 1,
    warn: "Là script PowerShell, chạy qua powershell -File. Hook import từ Claude Code có thể chặn tool call: theo dõi sự kiện rejected." },
  { cli: "agy" as Cli, path: "C:\\Users\\Admin\\AppData\\Local\\agy\\bin\\agy.exe", version: "1.3.0", headless: "-p --output-format stream-json", resume: "--conversation <id>", state: "quota" as const, label: "Hết quota tới 14:00", concurrency: 1,
    warn: "Bị từ chối quyền vẫn exit 0, chỉ báo ở stderr. Không ra output khi stdout không phải TTY: dùng node-pty." },
];

export const roleConfigs = [
  { role: "lead", cli: "claude" as Cli, reviewer: "codex" as Cli, tools: "Read, Grep, Glob", attempts: 2, note: "Chỉ đọc. Lead không sửa code." },
  { role: "dev-be", cli: "codex" as Cli, reviewer: "claude" as Cli, tools: "Read, Edit, Write, Bash(npm test:*), Bash(npm run build:*), Bash(git status), Bash(git diff:*)", attempts: 3 },
  { role: "dev-fe", cli: "claude" as Cli, reviewer: "codex" as Cli, tools: "Read, Edit, Write, Bash(npm test:*), Bash(npm run build:*), Bash(git status), Bash(git diff:*)", attempts: 3 },
  { role: "qa", cli: "cursor" as Cli, reviewer: "claude" as Cli, tools: "Read, Grep, Glob, Bash(npm test:*), Bash(npx playwright test:*)", attempts: 2 },
  { role: "devops", cli: "agy" as Cli, reviewer: "codex" as Cli, tools: "Read, Edit, Write, Bash(docker compose:*)", attempts: 3, note: "agy đang hết quota. Task devops chờ tới 14:00." },
];
