import { leadStopped, type Project, type Task } from "./view";

export type InboxItem = {
  key: string; kind: "approve" | "plan" | "lead" | "paused" | "failed";
  project: Project; task?: Task; title: string; why: string; href: string;
};

const TASK_KIND = { awaiting_approval: "approve", paused: "paused", failed: "failed" } as const;
export const KIND_LABEL: Record<InboxItem["kind"], string> = {
  approve: "Duyệt merge", plan: "Duyệt plan", lead: "Lead đã dừng", paused: "Tạm dừng", failed: "Thất bại",
};
const WHY = {
  awaiting_approval: "Kiểm chứng và review đều đạt. Duyệt để merge.",
  paused: "Chưa có CLI thay thế. Mở task để đổi CLI hoặc chạy tiếp.",
  failed: "Thất bại. Xem lý do rồi chạy lại.",
};

/** Everything that cannot move until a person acts, decisions before repairs. */
export function inbox(projects: Project[]): InboxItem[] {
  const items = projects.flatMap((project): InboxItem[] => {
    const base = `/projects/${project.id}`;
    const stopped = leadStopped(project);
    return [
      ...(stopped ? [{ key: `lead-${project.id}`, kind: "lead" as const, project, title: `${project.leadCli} chưa lập được plan`, why: stopped, href: base }] : []),
      ...(project.phase === "plan_review" ? [{ key: `plan-${project.id}`, kind: "plan" as const, project, title: `Plan ${project.tasks.length} task chờ duyệt`, why: "Lead đã chia việc. Chưa có gì chạy cho tới khi bạn duyệt.", href: `${base}/plan` }] : []),
      ...project.tasks.flatMap((task) => {
        if (task.status !== "awaiting_approval" && task.status !== "paused" && task.status !== "failed") return [];
        const why = task.status === "awaiting_approval" ? WHY.awaiting_approval : task.note ?? WHY[task.status];
        return [{ key: task.uid, kind: TASK_KIND[task.status], project, task, title: `${task.id} ${task.title}`, why, href: `${base}/tasks/${task.uid}` }];
      }),
    ];
  });
  const order = Object.keys(KIND_LABEL);
  return items.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
