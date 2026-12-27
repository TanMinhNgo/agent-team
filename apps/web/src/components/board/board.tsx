"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Lamp } from "@/components/lamp";
import { Button } from "@/components/ui/button";
import type { StatusView, TaskStatus } from "@agent-team/shared";
import { AskLead } from "@/components/ask-lead";
import { LoadState } from "@/components/load-state";
import { useProject, useStatus } from "@/lib/api";
import { clock, leadStopped, toProject, type Project } from "@/lib/view";
import { spring } from "@/lib/motion";
import { STATUS, SUMMARY_ORDER, TONE } from "@/lib/status";
import { cn } from "@/lib/utils";
import { ConnectGithub } from "./connect-github";
import { TaskPanel } from "./task-panel";
import { Sheet } from "@/components/sheet";
import { useMediaQuery } from "@/lib/use-media-query";
import { TrackDiagram } from "./track-diagram";

const TODO: Partial<Record<TaskStatus, string>> = {
  awaiting_approval: "Kiểm chứng và review đều đạt. Duyệt để merge.",
  paused: "Chưa có CLI thay thế. Mở task để đổi CLI hoặc chạy tiếp.",
  failed: "Thất bại. Xem lý do rồi chạy lại.",
};

export function BoardPage({ id }: { id: string }) {
  const { data, error } = useProject(id);
  const { data: status } = useStatus();
  if (!data) return <LoadState error={error} />;
  return <Board project={toProject(data)} queues={status?.queues ?? []} />;
}

function LeadPlanning({ project }: { project: Project }) {
  const stopped = leadStopped(project);
  return (
    <div className={cn("flex max-w-[70ch] flex-col items-start gap-3 rounded-2xl bg-card p-5 ring-2", stopped ? "ring-st-amber" : "ring-st-blue")} aria-live="polite">
      <p className="flex items-center gap-2.5 font-semibold"><Lamp status={stopped ? "paused" : "running"} /> {project.leadCli} {stopped ? "đã dừng, chưa có plan" : "đang lập plan"}</p>
      <p className="leading-relaxed text-ink-2">{stopped ?? "Lead đọc ý tưởng và repo rồi đề xuất danh sách task. Trang này tự cập nhật khi có plan."}</p>
      {stopped && <AskLead projectId={project.id} />}
    </div>
  );
}

function Board({ project, queues }: { project: Project; queues: StatusView["queues"] }) {
  const wide = useMediaQuery("(min-width: 1280px)");
  const [selectedId, setSelectedId] = useState<string | null>(project.tasks.find((t) => t.status === "awaiting_approval")?.id ?? null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const select = (id: string) => { setSelectedId(id); setSheetOpen(true); };
  const selected = project.tasks.find((t) => t.id === selectedId);
  const counts = SUMMARY_ORDER.map((s) => ({ s, n: project.tasks.filter((t) => t.status === s).length })).filter((c) => c.n);
  const todo = project.tasks.filter((t) => TODO[t.status]);

  return (
    <div className="grid min-h-screen grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px]">
      <main className="flex min-w-0 flex-col gap-6 p-6">
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="max-w-[70ch]">
            <h1 className="display font-heading text-[34px] font-bold">{project.name}</h1>
            <p className="mt-1 leading-relaxed text-ink-2">{project.idea}</p>
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-[14px]">
            <dt className="text-ink-2">Nhánh gốc</dt><dd className="font-mono text-[13px]">{project.baseBranch}</dd>
            <dt className="text-ink-2">Tạo lúc</dt><dd>{clock(project.createdAt)}</dd>
            <dt className="text-ink-2">Lead</dt><dd>{project.leadCli}</dd>
            <dt className="text-ink-2">GitHub</dt><dd>{project.github
              ? <a className="text-st-blue hover:underline" href={`https://github.com/${project.github}/pulls`} target="_blank" rel="noreferrer">{project.github}</a>
              : <button type="button" className="text-st-blue hover:underline" aria-expanded={connecting} onClick={() => setConnecting((v) => !v)}>Kết nối repo</button>}</dd>
          </dl>
        </header>

        {connecting && !project.github && <ConnectGithub projectId={project.id} onDone={() => setConnecting(false)} />}

        {counts.length > 0 && <section aria-label="Tiến độ" className="flex flex-col gap-2">
          <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-black/5">
            {counts.map(({ s, n }, i) => (
              <motion.span key={s} title={STATUS[s].label} className="h-full origin-left" style={{ flexGrow: n, background: TONE[STATUS[s].tone].lamp }}
                initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...spring, delay: i * 0.05 }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
            {counts.map(({ s, n }) => (
              <li key={s} className="flex items-center gap-1.5"><Lamp status={s} className="size-2.5" /><span className="font-semibold">{n}</span> {STATUS[s].label}</li>
            ))}
          </ul>
        </section>}

        <section aria-label="Hàng đợi CLI" className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(136px,1fr))]">
          {queues.map((q) => {
            const here = project.tasks.filter((t) => t.runs.some((r) => r.status === "running" && r.cli === q.cli)).map((t) => t.id);
            const paused = q.paused > 0;
            return (
              <div key={q.cli} className={cn("flex min-w-0 flex-col gap-1.5 rounded-xl bg-card px-3 py-2.5 ring-1", paused ? "ring-st-red" : "ring-black/5")}>
                <span className="flex justify-between gap-2 text-[15px]"><span className="font-semibold">{q.cli}</span><span className="text-ink-2">{q.running}/{q.capacity}</span></span>
                <span className="flex gap-1">
                  {Array.from({ length: Math.min(q.capacity, 4) }, (_, i) => (
                    <span key={i} className={cn("flex h-[22px] min-w-0 flex-1 items-center justify-center truncate rounded-md font-mono text-[12px] ring-1 ring-inset",
                      i < q.running ? "bg-st-amber text-ink ring-st-amber"
                        : paused ? "bg-[repeating-linear-gradient(135deg,rgb(255_59_48/0.5)_0_2px,transparent_2px_6px)] ring-st-red" : "text-ink-3 ring-black/15")}>
                      {i < q.running ? here[i] ?? "bận" : paused ? "" : "trống"}
                    </span>
                  ))}
                </span>
                <span className={cn("text-[12.5px]", paused ? "text-st-red-ink" : "text-ink-2")}>
                  {paused ? "Đang hết hạn mức" : q.waiting ? `${q.waiting} lượt đang chờ` : "Không có lượt chờ"}
                </span>
              </div>
            );
          })}
        </section>

        {project.phase === "planning" && <LeadPlanning project={project} />}
        {project.phase === "plan_review" && (
          <div className="flex max-w-[70ch] flex-wrap items-center gap-3 rounded-2xl bg-card p-4 ring-2 ring-st-blue">
            <p className="min-w-[24ch] flex-1 leading-relaxed">Lead đề xuất {project.tasks.length} task. Xem sơ đồ, mở từng task để đọc tiêu chí nghiệm thu, rồi duyệt để bắt đầu chạy.</p>
            <Button asChild className="h-11 rounded-xl px-4 text-[15px]"><Link href={`/projects/${project.id}/plan`}>Xem và giao task</Link></Button>
          </div>
        )}

        {project.phase !== "planning" && project.tasks.length > 0 && <TrackDiagram tasks={project.tasks} selectedId={selectedId} onSelect={select} />}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <section>
            <h2 className="title mb-2 text-[19px] font-semibold">Cần bạn xử lý</h2>
            {todo.length ? (
              <ul className="flex flex-col gap-1.5">
                {todo.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => select(t.id)}
                      className="flex min-h-11 w-full items-start gap-2.5 rounded-xl bg-card px-3 py-2.5 text-left ring-1 ring-black/5 transition-[transform,box-shadow] hover:shadow-md active:scale-[0.98] motion-reduce:active:scale-100">
                      <Lamp status={t.status} className="mt-1" />
                      <span className="flex-1 leading-snug"><span className="font-semibold">{t.id} {t.title}</span><span className="block text-[14px] text-ink-2">{t.status === "failed" && t.note ? t.note : TODO[t.status]}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-ink-2">Không có gì đang chờ bạn.</p>}
          </section>
          <section>
            <h2 className="title mb-2 text-[19px] font-semibold">Hoạt động gần đây</h2>
            <ol className="border-l-2 border-black/10">
              {project.feed.slice(0, 12).map((f) => (
                <li key={f.id} className="relative grid grid-cols-[84px_72px_1fr] gap-2 py-1.5 pl-3.5 text-[14px] leading-snug">
                  <span aria-hidden className="absolute -left-[6px] top-[11px] size-2.5 rounded-full" style={{ background: TONE[f.tone].lamp }} />
                  <span className="font-mono text-[12.5px] text-ink-2">{clock(f.ts)}</span><span className="truncate font-semibold">{project.tasks.find((t) => t.uid === f.taskId)?.id ?? "–"}</span><span>{f.text}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </main>

      {!wide && (
        <Sheet open={sheetOpen && !!selected} onClose={() => setSheetOpen(false)} label={selected ? `${selected.id} ${selected.title}` : "Chi tiết task"}>
          {selected && <TaskPanel task={selected} project={project} />}
        </Sheet>
      )}

      <aside aria-label="Chi tiết task" className="hidden border-hair bg-card xl:sticky xl:top-0 xl:block xl:h-screen xl:overflow-y-auto xl:border-l">
        <AnimatePresence mode="wait" initial={false}>
          {selected ? (
            <motion.div key={selected.id} className="h-full" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2, ease: "easeOut" }}>
              <TaskPanel task={selected} project={project} />
            </motion.div>
          ) : (
            <p className="p-6 leading-relaxed text-ink-2">Chọn một task trên sơ đồ để xem tiêu chí, thay đổi, log và review.</p>
          )}
        </AnimatePresence>
      </aside>
    </div>
  );
}
