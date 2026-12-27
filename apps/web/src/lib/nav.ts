import { Bot, ChartNoAxesColumn, FileDiff, Folder, History, House, KanbanSquare, Settings, ShieldCheck } from "lucide-react";

export type NavItem = { href: string; label: string; icon: typeof House; on: (path: string) => boolean };

/** The board belongs to one project: the open one, else the newest. */
export function navItems(path: string, firstProjectId?: string) {
  const board = `/projects/${path.match(/^\/projects\/(?!new)([^/]+)/)?.[1] ?? firstProjectId ?? "new"}`;
  const item = (href: string, label: string, icon: NavItem["icon"], on: NavItem["on"] = (p) => p.startsWith(href)): NavItem => ({ href, label, icon, on });
  return {
    home: item("/", "Trang chủ", House, (p) => p === "/"),
    team: item("/team", "Đội agent", Bot),
    board: item(board, "Bảng task", KanbanSquare, (p) => /^\/projects\/(?!new)./.test(p)),
    approvals: item("/approvals", "Phê duyệt", ShieldCheck),
    review: item("/review", "Review code", FileDiff),
    projects: item("/projects", "Dự án", Folder, (p) => p === "/projects" || p === "/projects/new"),
    runs: item("/runs", "Lịch sử chạy", History),
    analytics: item("/analytics", "Thống kê", ChartNoAxesColumn),
    settings: item("/settings", "Cấu hình", Settings),
  };
}
