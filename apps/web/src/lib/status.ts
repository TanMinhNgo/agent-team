import type { TaskStatus } from "@agent-team/shared";

export type Tone = "off" | "green" | "amber" | "red" | "blue";
type Meta = { label: string; tone: Tone; live?: boolean; hollow?: boolean };

export const STATUS: Record<TaskStatus, Meta> = {
  draft: { label: "Nháp", tone: "off", hollow: true },
  ready: { label: "Sẵn sàng", tone: "green", hollow: true },
  running: { label: "Đang chạy", tone: "amber", live: true },
  verifying: { label: "Đang kiểm chứng", tone: "amber", live: true },
  reviewing: { label: "Đang review", tone: "amber", live: true },
  awaiting_approval: { label: "Chờ bạn duyệt", tone: "blue" },
  done: { label: "Đã merge", tone: "green" },
  changes_requested: { label: "Cần sửa", tone: "red", hollow: true },
  blocked: { label: "Chờ task trước", tone: "off" },
  paused: { label: "Tạm dừng", tone: "amber", hollow: true },
  failed: { label: "Thất bại", tone: "red" },
};

/** Lamp fill colour (CSS var) and a text colour that passes 4.5:1 on white. */
export const TONE: Record<Tone, { lamp: string; ink: string }> = {
  off: { lamp: "var(--color-st-off)", ink: "var(--color-ink-2)" },
  green: { lamp: "var(--color-st-green)", ink: "var(--color-st-green-ink)" },
  amber: { lamp: "var(--color-st-amber)", ink: "var(--color-st-amber-ink)" },
  red: { lamp: "var(--color-st-red)", ink: "var(--color-st-red-ink)" },
  blue: { lamp: "var(--color-st-blue)", ink: "var(--color-st-blue)" },
};

/** Soft-surface colour class for chips and board columns. */
export const TINT: Record<Tone, string> = { off: "c-slate", green: "c-green", amber: "c-amber", red: "c-red", blue: "c-indigo" };

/** The main route a task travels; side states sit at the step they branched from. */
export const PIPELINE: { status: TaskStatus; label: string }[] = [
  { status: "draft", label: "Nháp" },
  { status: "ready", label: "Sẵn sàng" },
  { status: "running", label: "Làm" },
  { status: "verifying", label: "Kiểm chứng" },
  { status: "reviewing", label: "Review" },
  { status: "awaiting_approval", label: "Bạn duyệt" },
  { status: "done", label: "Merge" },
];
const SIDE: Partial<Record<TaskStatus, number>> = { blocked: 0, changes_requested: 2, paused: 2, failed: 2 };

export function pipelineIndex(status: TaskStatus) {
  const i = PIPELINE.findIndex((s) => s.status === status);
  return i >= 0 ? i : SIDE[status] ?? 0;
}

export const SUMMARY_ORDER: TaskStatus[] = [
  "done", "awaiting_approval", "running", "verifying", "reviewing", "changes_requested", "paused", "failed", "ready", "blocked", "draft",
];
