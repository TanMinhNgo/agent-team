import type { TaskStatus } from "./mock";

type Meta = { label: string; lamp: string; live?: boolean; hollow?: boolean };

export const STATUS: Record<TaskStatus, Meta> = {
  draft: { label: "Nháp", lamp: "lamp-off", hollow: true },
  ready: { label: "Sẵn sàng", lamp: "lamp-green", hollow: true },
  running: { label: "Đang chạy", lamp: "lamp-amber", live: true },
  verifying: { label: "Đang kiểm chứng", lamp: "lamp-amber", live: true },
  reviewing: { label: "Đang review", lamp: "lamp-amber", live: true },
  awaiting_approval: { label: "Chờ bạn duyệt", lamp: "lamp-blue" },
  done: { label: "Xong", lamp: "lamp-green" },
  changes_requested: { label: "Cần sửa", lamp: "lamp-red", hollow: true },
  blocked: { label: "Chờ task trước", lamp: "lamp-off" },
  paused: { label: "Tạm dừng", lamp: "lamp-amber", hollow: true },
  failed: { label: "Thất bại", lamp: "lamp-red" },
};

/** The main route a task travels; side states (blocked, paused…) sit off it. */
export const PIPELINE: { status: TaskStatus; label: string }[] = [
  { status: "draft", label: "Nháp" },
  { status: "ready", label: "Sẵn sàng" },
  { status: "running", label: "Làm" },
  { status: "verifying", label: "Kiểm chứng" },
  { status: "reviewing", label: "Review" },
  { status: "awaiting_approval", label: "Bạn duyệt" },
  { status: "done", label: "Merge" },
];
