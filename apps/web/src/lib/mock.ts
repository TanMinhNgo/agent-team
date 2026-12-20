// shortcut: local types + fake data until @agent-team/shared schemas and the server API exist (M2).

export type TaskStatus =
  | "draft" | "ready" | "running" | "verifying" | "reviewing" | "awaiting_approval" | "done"
  | "changes_requested" | "blocked" | "paused" | "failed";

export type Cli = "claude" | "codex" | "cursor" | "agy";

export type Check = { name: "test" | "lint" | "build"; ok: boolean; seconds: number };

export type Run = {
  id: string;
  attempt: number;
  cli: Cli;
  kind: "work" | "review";
  status: "running" | "succeeded" | "failed" | "paused";
  startedAt: string;
  log: string[];
};

export type Task = {
  id: string;
  title: string;
  role: string;
  cli: Cli;
  reviewer: Cli;
  status: TaskStatus;
  dependsOn: string[];
  attempts: number;
  maxAttempts: number;
  criteria: { text: string; met: boolean | null }[];
  checks: Check[];
  runs: Run[];
  note?: string;
};

export type Project = {
  id: string;
  name: string;
  idea: string;
  phase: "plan_review" | "running";
  tasks: Task[];
};

export const queues: { cli: Cli | "verify"; capacity: number; busy: number; paused?: string }[] = [
  { cli: "claude", capacity: 2, busy: 0 },
  { cli: "codex", capacity: 2, busy: 1 },
  { cli: "cursor", capacity: 1, busy: 0 },
  { cli: "agy", capacity: 1, busy: 0, paused: "Hết quota, mở lại lúc 14:00" },
  { cli: "verify", capacity: 2, busy: 0 },
];

export const projects: Project[] = [
  {
    id: "bookshop",
    name: "Cửa hàng sách mini",
    idea: "Trang bán sách nhỏ: danh mục, giỏ hàng, thanh toán giả lập, chạy được bằng docker compose.",
    phase: "running",
    tasks: [
      {
        id: "T1", title: "Schema sách và đơn hàng", role: "dev-be", cli: "codex", reviewer: "claude",
        status: "done", dependsOn: [], attempts: 1, maxAttempts: 3,
        criteria: [
          { text: "Bảng books, orders, order_items có khoá ngoại", met: true },
          { text: "Migration chạy được trên DB trống", met: true },
        ],
        checks: [{ name: "test", ok: true, seconds: 4 }, { name: "lint", ok: true, seconds: 2 }, { name: "build", ok: true, seconds: 9 }],
        runs: [{ id: "r-101", attempt: 1, cli: "codex", kind: "work", status: "succeeded", startedAt: "09:12", log: ["Đã tạo migration 0000_init.sql", "result.json đã ghi"] }],
      },
      {
        id: "T6", title: "Dockerfile và CI", role: "devops", cli: "agy", reviewer: "codex",
        status: "paused", dependsOn: [], attempts: 1, maxAttempts: 3,
        criteria: [
          { text: "docker compose up chạy cả web và api", met: null },
          { text: "CI chạy test trên mỗi push", met: null },
        ],
        checks: [],
        runs: [{ id: "r-102", attempt: 1, cli: "agy", kind: "work", status: "paused", startedAt: "09:14", log: ["stderr: quota exceeded for model", "Hàng đợi run-agy đã tạm dừng"] }],
        note: "Antigravity hết quota. Hàng đợi tự mở lại lúc 14:00.",
      },
      {
        id: "T2", title: "API danh mục sách", role: "dev-be", cli: "codex", reviewer: "claude",
        status: "awaiting_approval", dependsOn: ["T1"], attempts: 1, maxAttempts: 3,
        criteria: [
          { text: "GET /books hỗ trợ phân trang và lọc theo thể loại", met: true },
          { text: "Trả 404 có thông báo khi không thấy sách", met: true },
          { text: "Có test cho cả trường hợp lỗi", met: true },
        ],
        checks: [{ name: "test", ok: true, seconds: 6 }, { name: "lint", ok: true, seconds: 2 }, { name: "build", ok: true, seconds: 11 }],
        runs: [
          { id: "r-103", attempt: 1, cli: "codex", kind: "work", status: "succeeded", startedAt: "09:31", log: ["Đọc brief.md", "Sửa src/routes/books.ts", "Thêm 8 test", "result.json đã ghi"] },
          { id: "r-107", attempt: 1, cli: "claude", kind: "review", status: "succeeded", startedAt: "09:58", log: ["review.md: đạt, gợi ý đổi tên biến pageSize"] },
        ],
      },
      {
        id: "T3", title: "API giỏ hàng", role: "dev-be", cli: "codex", reviewer: "claude",
        status: "running", dependsOn: ["T1"], attempts: 2, maxAttempts: 3,
        criteria: [
          { text: "Thêm, bớt, xoá sản phẩm trong giỏ", met: null },
          { text: "Giỏ gắn với phiên, không cần đăng nhập", met: null },
        ],
        checks: [{ name: "test", ok: false, seconds: 5 }],
        runs: [
          { id: "r-104", attempt: 1, cli: "codex", kind: "work", status: "failed", startedAt: "09:33", log: ["test: 2 failed / 11", "cart.remove không giảm số lượng"] },
          { id: "r-110", attempt: 2, cli: "codex", kind: "work", status: "running", startedAt: "10:05", log: ["Đọc review.md lần trước", "Sửa src/routes/cart.ts", "Chạy npm test…"] },
        ],
      },
      {
        id: "T4", title: "Trang danh mục", role: "dev-fe", cli: "claude", reviewer: "codex",
        status: "blocked", dependsOn: ["T2"], attempts: 0, maxAttempts: 3,
        criteria: [{ text: "Lưới sách, lọc thể loại, phân trang", met: null }],
        checks: [], runs: [],
      },
      {
        id: "T5", title: "Trang giỏ hàng", role: "dev-fe", cli: "claude", reviewer: "codex",
        status: "blocked", dependsOn: ["T3"], attempts: 0, maxAttempts: 3,
        criteria: [{ text: "Sửa số lượng, xoá, hiển thị tổng tiền", met: null }],
        checks: [], runs: [],
      },
      {
        id: "T8", title: "Thanh toán giả lập", role: "dev-be", cli: "codex", reviewer: "claude",
        status: "changes_requested", dependsOn: ["T3"], attempts: 1, maxAttempts: 3,
        criteria: [
          { text: "POST /checkout tạo đơn và xoá giỏ", met: true },
          { text: "Không cho thanh toán giỏ trống", met: false },
        ],
        checks: [{ name: "test", ok: true, seconds: 5 }, { name: "lint", ok: true, seconds: 2 }, { name: "build", ok: true, seconds: 10 }],
        runs: [{ id: "r-108", attempt: 1, cli: "claude", kind: "review", status: "succeeded", startedAt: "10:01", log: ["review.md: giỏ trống vẫn tạo đơn 0đ"] }],
        note: "Bạn yêu cầu sửa: chặn thanh toán khi giỏ trống.",
      },
      {
        id: "T7", title: "Test end-to-end luồng mua", role: "qa", cli: "cursor", reviewer: "claude",
        status: "blocked", dependsOn: ["T4", "T5"], attempts: 0, maxAttempts: 2,
        criteria: [{ text: "Chọn sách, thêm giỏ, thanh toán thành công", met: null }],
        checks: [], runs: [],
      },
    ],
  },
  {
    id: "cli-notes",
    name: "CLI ghi chú nhanh",
    idea: "Công cụ dòng lệnh lưu ghi chú vào SQLite, tìm kiếm full-text.",
    phase: "plan_review",
    tasks: [
      { id: "N1", title: "Lưu trữ SQLite", role: "dev-be", cli: "codex", reviewer: "claude", status: "draft", dependsOn: [], attempts: 0, maxAttempts: 3, criteria: [{ text: "Tạo DB khi chạy lần đầu", met: null }], checks: [], runs: [] },
      { id: "N2", title: "Lệnh add và list", role: "dev-be", cli: "codex", reviewer: "claude", status: "draft", dependsOn: ["N1"], attempts: 0, maxAttempts: 3, criteria: [{ text: "notes add \"...\" in ra id", met: null }], checks: [], runs: [] },
      { id: "N3", title: "Tìm kiếm full-text", role: "dev-be", cli: "claude", reviewer: "codex", status: "draft", dependsOn: ["N1"], attempts: 0, maxAttempts: 3, criteria: [{ text: "notes search trả kết quả theo độ khớp", met: null }], checks: [], runs: [] },
      { id: "N4", title: "Test tích hợp", role: "qa", cli: "cursor", reviewer: "claude", status: "draft", dependsOn: ["N2", "N3"], attempts: 0, maxAttempts: 2, criteria: [{ text: "Cả 3 lệnh chạy đúng trên DB tạm", met: null }], checks: [], runs: [] },
    ],
  },
];
