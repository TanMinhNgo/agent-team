"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { AssignCli } from "@/components/board/assign-cli";
import { Criteria, EventLog, PullRequest, Review, stuckNote, TaskActions } from "@/components/board/task-panel";
import { StatusLabel } from "@/components/lamp";
import { Segmented } from "@/components/segmented";
import { Trail } from "@/components/trail";
import { LoadState } from "@/components/load-state";
import { useProject } from "@/lib/api";
import { clock, took, toProject, type Project, type Task } from "@/lib/view";
import { cn } from "@/lib/utils";

type DiffKind = NonNullable<Task["files"][number]["lines"]>[number]["kind"];
const LINE: Record<DiffKind, string> = { "+": "bg-st-green/12", "-": "bg-st-red/10", " ": "", "@": "bg-fill text-ink-2" };
const SIGN: Record<DiffKind, string> = { "+": "text-st-green-ink", "-": "text-st-red-ink", " ": "", "@": "" };

/** Start time per pipeline step, only where a recorded run proves it. */
function times(task: Task) {
  const at = (kind: "work" | "review") => { const r = task.runs.findLast((x) => x.kind === kind); return r ? clock(r.startedAt) : ""; };
  return ["", "", at("work"), "", at("review"), "", ""];
}

export function TaskPage({ projectId, taskId }: { projectId: string; taskId: string }) {
  const { data, error } = useProject(projectId);
  if (!data) return <LoadState error={error} />;
  const project = toProject(data);
  const task = project.tasks.find((t) => t.uid === taskId);
  if (!task) return <p className="p-6 text-ink-2 lg:p-8">Task này không còn trong dự án. <Link className="text-st-blue hover:underline" href={`/projects/${projectId}`}>Về bảng điều phối</Link></p>;
  return <TaskDetail project={project} task={task} />;
}

function TaskDetail({ project, task }: { project: Project; task: Task }) {
  const [picked, setFile] = useState("");
  const f = task.files.find((x) => x.path === picked) ?? task.files[0];
  const file = f?.path ?? "";
  const add = task.files.reduce((s, x) => s + x.add, 0);
  const del = task.files.reduce((s, x) => s + x.del, 0);
  const note = stuckNote(task, project);
  const work = task.runs.findLast((r) => r.kind === "work");

  return (
    <main className="flex flex-col gap-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="max-w-[70ch]">
          <p className="text-[15px] text-ink-2"><Link className="text-st-blue hover:underline" href={`/projects/${project.id}`}>{project.name}</Link> / {task.id}</p>
          <StatusLabel status={task.status} className="mt-3" />
          <h1 className="display mt-1 font-heading text-[34px] font-bold">{task.title}</h1>
          <p className="mt-1.5 text-ink-2">Vai {task.role}, {task.cli} làm, {task.reviewer} review.</p>
          <details className="mt-2">
            <summary className="w-fit cursor-pointer py-1 text-[15px] text-st-blue">Mô tả giao cho agent</summary>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink-2">{task.goal}</p>
          </details>
        </div>
        <div className="flex w-full flex-col gap-5 sm:w-[340px]">
          <PullRequest task={task} project={project} />
          <TaskActions key={task.status} task={task} project={project} />
          <AssignCli task={task} project={project} />
        </div>
      </header>

      {note && <p className="max-w-[80ch] rounded-xl bg-st-amber/10 px-4 py-3 text-[15px] leading-snug ring-1 ring-st-amber/40">{note}</p>}

      <div className="elevated overflow-x-auto rounded-2xl bg-card px-5 py-4"><div className="min-w-[560px]"><Trail status={task.status} times={times(task)} size="lg" /></div></div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
        {[["Nhánh", task.branch ?? "chưa tạo"], ["Session", task.runs.findLast((r) => r.sessionId)?.sessionId ?? "chưa có"],
          ["Lần thử", `${task.attempts} / tối đa ${task.maxAttempts}`], ["Thời gian làm", work ? took(work) || "đang chạy" : "chưa chạy"],
          ["Commit merge", task.mergedSha?.slice(0, 10) ?? "chưa merge"]].map(([k, v]) => (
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
                items={task.files.map((x) => ({ value: x.path, label: x.path.split("/").pop() ?? x.path, badge: <><span className="text-st-green-ink">+{x.add}</span> <span className="text-st-red-ink">−{x.del}</span></> }))} />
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
                `$ npm ${c.name === "test" || c.name === "install" ? c.name : `run ${c.name}`}\n  ${c.ok ? "✓" : "✗"} ${c.detail}`).join("\n")}</pre>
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
      </section>
    </main>
  );
}
