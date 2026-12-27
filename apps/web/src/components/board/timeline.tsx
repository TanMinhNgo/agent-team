import { useEffect, useState } from "react";
import { CLI_NAME } from "@/lib/crew";
import { clock, took, type Task } from "@/lib/view";
import { cn } from "@/lib/utils";

/** Each run as a bar on one shared time axis, from the first run to now. */
export function Timeline({ tasks, onSelect }: { tasks: Task[]; onSelect: (id: string) => void }) {
  // Unfinished bars grow with the clock.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(timer); }, []);
  const runs = tasks.flatMap((t) => t.runs);
  if (!runs.length) return <p className="elevated rounded-2xl bg-card p-8 text-center text-ink-2">Chưa có lượt chạy nào để vẽ dòng thời gian.</p>;
  const start = Math.min(...runs.map((r) => Date.parse(r.startedAt)));
  const active = runs.some((r) => !r.finishedAt);
  const end = Math.max(...runs.map((r) => (r.finishedAt ? Date.parse(r.finishedAt) : now)), start + 60_000);
  const at = (ts: number) => ((ts - start) / (end - start)) * 100;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className="elevated overflow-x-auto rounded-2xl bg-card">
      <div className="min-w-[820px]">
        <div className="grid grid-cols-[230px_1fr] border-b text-[12px] text-ink-2">
          <span className="px-3.5 py-2.5">Task</span>
          <span className="flex justify-between py-2.5 pr-3.5 tabular-nums">{ticks.map((f) => <span key={f}>{f === 1 && active ? "bây giờ" : clock(new Date(start + (end - start) * f).toISOString())}</span>)}</span>
        </div>
        {tasks.filter((t) => t.runs.length).map((t) => (
          <div key={t.uid} className="grid h-[42px] grid-cols-[230px_1fr] items-center border-b last:border-0">
            <button type="button" onClick={() => onSelect(t.id)} className="flex h-full min-w-0 items-center gap-2 px-3.5 text-left hover:underline"><span className="shrink-0 font-mono text-[12px] text-ink-2">{t.id}</span><span className="truncate text-[13px]">{t.title}</span></button>
            <span className="relative mr-3.5 h-7">
              {t.runs.map((r) => {
                const label = `${r.kind === "work" ? "Làm" : "Review"} lần ${r.attempt}, ${CLI_NAME[r.cli]}, ${clock(r.startedAt)}, ${took(r) || "chưa xong"}${r.status === "failed" ? ", lỗi" : ""}`;
                const left = at(Date.parse(r.startedAt));
                const width = Math.max(0, at(r.finishedAt ? Date.parse(r.finishedAt) : end) - left);
                return (
                  <button key={r.id} type="button" title={label} aria-label={label} onClick={() => onSelect(t.id)}
                    className={cn("absolute inset-y-0 min-w-1.5 truncate rounded-[8px] border-2 border-card bg-[color-mix(in_oklab,var(--c)_34%,var(--card))] px-1.5 text-left text-[11.5px] font-semibold text-(--ci) hover:brightness-95", `c-${r.cli}`, r.kind === "review" && "bg-(--cs)", r.status === "failed" && "outline-1 -outline-offset-2 outline-st-red")}
                    style={{ left: `${left}%`, width: `${width}%` }}>
                    {width > 10 && CLI_NAME[r.cli]}
                  </button>
                );
              })}
            </span>
          </div>
        ))}
      </div>
      <p className="border-t px-3.5 py-2.5 text-[12px] text-ink-2">Màu theo CLI. Nền đậm là lượt làm, nền nhạt là lượt review, viền đỏ là lượt lỗi.</p>
    </div>
  );
}
