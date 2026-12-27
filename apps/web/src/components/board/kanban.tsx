import { FileDiff, ListChecks, Lock } from "lucide-react";
import type { TaskStatus } from "@agent-team/shared";
import { BotAvatar } from "@/components/bot";
import { Chip } from "@/components/kit";
import { CLI_NAME } from "@/lib/crew";
import { STATUS, TINT } from "@/lib/status";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/view";

/** Columns follow the task's route. Cards are not draggable: only the server's rules move a task. */
const LANES: { name: string; tint: string; statuses: TaskStatus[] }[] = [
  { name: "Chờ chạy", tint: "c-slate", statuses: ["draft", "blocked", "ready"] },
  { name: "Đang làm", tint: "c-cursor", statuses: ["running", "changes_requested", "paused"] },
  { name: "Kiểm chứng", tint: "c-amber", statuses: ["verifying"] },
  { name: "Review", tint: "c-violet", statuses: ["reviewing"] },
  { name: "Chờ bạn duyệt", tint: "c-indigo", statuses: ["awaiting_approval"] },
  { name: "Thất bại", tint: "c-red", statuses: ["failed"] },
  { name: "Đã merge", tint: "c-green", statuses: ["done"] },
];

export function Kanban({ tasks, all, selectedId, onSelect }: { tasks: Task[]; all: Task[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="flex items-stretch gap-3 overflow-x-auto pb-3 [scrollbar-width:thin]">
      {LANES.map((lane) => {
        const items = tasks.filter((t) => lane.statuses.includes(t.status));
        return (
          <section key={lane.name} aria-label={lane.name} className={cn("flex w-[256px] shrink-0 flex-col gap-2 rounded-[18px] bg-[color-mix(in_oklab,var(--cs)_45%,var(--background))] px-2 py-2.5", lane.tint)}>
            <h2 className="flex items-center gap-2 px-2 pb-1 text-[13px] font-semibold"><span aria-hidden className="size-[9px] rounded-[3px] bg-(--c)" /><span className="flex-1">{lane.name}</span><span className="text-[12px] font-normal text-ink-2">{items.length}</span></h2>
            {items.map((t) => {
              const wait = t.status === "blocked" ? t.dependsOn.filter((d) => all.find((x) => x.id === d)?.status !== "done") : [];
              const by = t.status === "reviewing" ? t.reviewer : t.cli;
              return (
                <button key={t.uid} type="button" onClick={() => onSelect(t.id)} aria-pressed={t.id === selectedId}
                  className={cn("elevated lift flex flex-col gap-2 rounded-2xl bg-card px-3 py-2.5 text-left", t.id === selectedId && "border-pri ring-2 ring-pri/25")}>
                  <span className="flex items-center justify-between gap-2"><span className="font-mono text-[12px] text-ink-2">{t.id}</span>
                    {lane.statuses.length > 1 && <Chip tint={TINT[STATUS[t.status].tone]} className="h-[19px] text-[11.5px]">{STATUS[t.status].label}</Chip>}</span>
                  <span className="leading-snug font-semibold">{t.title}</span>
                  {(t.status === "failed" || t.status === "paused") && t.note && <span className="line-clamp-2 text-[12px] text-st-red-ink">{t.note}</span>}
                  {wait.length > 0 && <span className="flex gap-1.5 text-[12px] text-ink-2"><Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />Chờ {wait.join(", ")}</span>}
                  <span className="flex items-center gap-2 text-[12px] text-ink-2">
                    <BotAvatar kind={by} size={24} /><span className="min-w-0 flex-1 truncate font-semibold text-ink">{CLI_NAME[by]}</span>
                    <span title="Tiêu chí đạt" className="flex items-center gap-1"><ListChecks aria-hidden className="size-3" />{t.criteria.filter((c) => c.met).length}/{t.criteria.length}</span>
                    {t.files.length > 0 && <span title="File thay đổi" className="flex items-center gap-1"><FileDiff aria-hidden className="size-3" />{t.files.length}</span>}
                  </span>
                </button>
              );
            })}
            {!items.length && <p className="rounded-[13px] border-[1.5px] border-dashed px-2 py-5 text-center text-[12px] text-ink-2">Trống</p>}
          </section>
        );
      })}
    </div>
  );
}
