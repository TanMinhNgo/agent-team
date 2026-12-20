"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Criteria, EventLog, Review, TaskActions } from "@/components/board/task-panel";
import { StatusLabel } from "@/components/lamp";
import { Segmented } from "@/components/segmented";
import { Trail } from "@/components/trail";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { DiffLine, Project, Task } from "@/lib/mock";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const LINE: Record<DiffLine["kind"], string> = { "+": "bg-st-green/12", "-": "bg-st-red/10", " ": "", "@": "bg-fill text-ink-2" };
const SIGN: Record<DiffLine["kind"], string> = { "+": "text-st-green-ink", "-": "text-st-red-ink", " ": "", "@": "" };

function times(task: Task) {
  // shortcut: step timestamps derived from the mock's run list; the server will store real transition times.
  const work = task.runs.find((r) => r.kind === "work")?.startedAt;
  const review = task.runs.find((r) => r.kind === "review")?.startedAt;
  return ["09:08", "09:24", work ?? "", task.checks.length ? "09:50" : "", review ?? "", task.status === "awaiting_approval" ? "09:59" : "", task.mergedSha ? "09:24" : ""];
}

export function TaskDetail({ project, task }: { project: Project; task: Task }) {
  const [file, setFile] = useState(task.files[0]?.path ?? "");
  const [ask, setAsk] = useState(false);
  const f = task.files.find((x) => x.path === file);
  const add = task.files.reduce((s, x) => s + x.add, 0);
  const del = task.files.reduce((s, x) => s + x.del, 0);
  const actions = TaskActions({ task, base: project.base, onAsk: () => setAsk((a) => !a) });

  return (
    <main className="flex flex-col gap-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="max-w-[70ch]">
          <p className="text-[15px] text-ink-2"><Link className="text-st-blue hover:underline" href={`/projects/${project.id}`}>{project.name}</Link> / {task.id}</p>
          <StatusLabel status={task.status} className="mt-3" />
          <h1 className="display mt-1 font-heading text-[34px] font-bold">{task.title}</h1>
          <p className="mt-1.5 leading-relaxed text-ink-2">{task.goal} Vai {task.role}, {task.cli} làm, {task.reviewer} review.</p>
        </div>
        {actions && (
          <div className="flex flex-wrap gap-2">{actions}</div>
        )}
      </header>

      <AnimatePresence initial={false}>
        {ask && (
          <motion.section initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring} className="overflow-hidden">
            <div className="flex flex-col gap-2.5 rounded-2xl bg-card p-4 ring-2 ring-st-red">
              <Label htmlFor="td-ask" className="text-[15px] font-semibold">Bạn muốn sửa gì?</Label>
              <Textarea id="td-ask" rows={3} autoFocus className="rounded-xl text-[15px] leading-relaxed" defaultValue="Giới hạn pageSize tối đa 50 và thêm test cho thể loại không tồn tại." />
              <p className="text-[14px] text-ink-2">Ghi vào .agent-tasks/{task.id}/review.md. {task.cli} chạy lại lần {task.attempts + 1} trên cùng nhánh, còn {task.maxAttempts - task.attempts} lần thử.</p>
              <div className="flex gap-2">
                <Button className="h-11 rounded-xl bg-st-red px-4 text-[15px] text-white hover:bg-st-red/90">Gửi yêu cầu sửa</Button>
                <Button variant="outline" className="h-11 rounded-xl px-4 text-[15px]" onClick={() => setAsk(false)}>Huỷ</Button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <div className="elevated overflow-x-auto rounded-2xl bg-card px-5 py-4"><div className="min-w-[560px]"><Trail status={task.status} times={times(task)} size="lg" /></div></div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
        {[["Nhánh", task.branch ?? "chưa tạo"], ["Worktree", task.branch ? `C:\\agw\\${task.id}` : "chưa tạo"], ["Session", task.session ?? "chưa có"],
          ["Lần thử", `${task.attempts} / tối đa ${task.maxAttempts}`], ["Thời gian làm", task.runs.find((r) => r.kind === "work")?.took ?? "chưa chạy"], ["Commit", task.mergedSha ?? "e4b71d9"]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-card px-3 py-2.5 ring-1 ring-black/5">
            <dt className="text-[13px] text-ink-2">{k}</dt><dd className="mt-0.5 break-all font-mono text-[13px]">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Thay đổi" className="flex min-w-0 flex-[3_1_520px] flex-col gap-2.5">
          <h2 className="title text-[19px] font-semibold">Thay đổi <span className="font-medium text-ink-2">{task.files.length} file, +{add} −{del}</span></h2>
          {task.files.length ? (
            <>
              <Segmented label="File thay đổi" mono value={file} onChange={setFile}
                items={task.files.map((x) => ({ value: x.path, label: x.path.split("/").pop(), badge: <><span className="text-st-green-ink">+{x.add}</span> <span className="text-st-red-ink">−{x.del}</span></> }))} />
              <div className="elevated overflow-hidden rounded-2xl bg-card">
                <p className="border-b border-hair bg-fill px-3 py-2 font-mono text-[12.5px]">{file}</p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div key={file} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="overflow-x-auto font-mono text-[12.5px] leading-[1.7]">
                    {f?.lines ? f.lines.map((l, i) => (
                      <div key={i} className={cn("grid min-w-[560px] grid-cols-[40px_40px_16px_1fr]", LINE[l.kind])}>
                        <span className="pr-2 text-right text-ink-3">{l.a}</span><span className="pr-2 text-right text-ink-3">{l.b}</span>
                        <span className={SIGN[l.kind]}>{l.kind === "+" || l.kind === "-" ? l.kind : ""}</span><span className="whitespace-pre">{l.code}</span>
                      </div>
                    )) : <p className="p-4 font-sans text-[14px] text-ink-2">Chưa có bản xem trước cho file này.</p>}
                  </motion.div>
                </AnimatePresence>
              </div>
            </>
          ) : <p className="text-ink-2">Chưa có thay đổi nào trên nhánh này.</p>}
        </section>

        <aside className="flex min-w-0 flex-[2_1_340px] flex-col gap-5">
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title text-[19px] font-semibold">Tiêu chí nghiệm thu <span className="font-medium text-ink-2">{task.criteria.filter((c) => c.met).length}/{task.criteria.length}</span></h2>
            <Criteria task={task} />
          </section>
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title mb-2.5 text-[19px] font-semibold">Kiểm chứng <span className="text-[15px] font-medium text-ink-2">chạy thật, không dùng LLM</span></h2>
            {task.checks.length ? (
              <pre className="whitespace-pre-wrap rounded-xl bg-code p-3 font-mono text-[12px] leading-relaxed text-[#f2f2f7]">{task.checks.map((c) =>
                `$ npm ${c.name === "test" ? "test" : `run ${c.name}`}\n  ${c.ok ? "✓" : "✗"} ${c.detail}`).join("\n")}</pre>
            ) : <p className="text-[15px] text-ink-2">Chưa chạy.</p>}
          </section>
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title mb-2.5 text-[19px] font-semibold">Review</h2>
            {task.review ? <Review task={task} /> : <p className="text-[15px] text-ink-2">Chưa review.</p>}
          </section>
        </aside>
      </div>

      <section>
        <h2 className="title mb-2.5 text-[19px] font-semibold">Dòng sự kiện, lượt gần nhất</h2>
        <EventLog events={task.events} />
        <p className="mt-2 text-[14px] text-ink-2">Log thô: logs\{task.id}\run-{task.attempts}.ndjson.</p>
      </section>
    </main>
  );
}
