"use client";

import Link from "next/link";
import { AssignCli } from "@/components/board/assign-cli";
import { Checks, Criteria, EventLog, PullRequest, Review, stuckNote, TaskActions } from "@/components/board/task-panel";
import { DiffView } from "@/components/diff-view";
import { PAGE, StatusChip } from "@/components/kit";
import { Trail } from "@/components/trail";
import { LoadState } from "@/components/load-state";
import { useProject } from "@/lib/api";
import { clock, took, toProject, type Project, type Task } from "@/lib/view";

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
  const add = task.files.reduce((s, x) => s + x.add, 0);
  const del = task.files.reduce((s, x) => s + x.del, 0);
  const note = stuckNote(task, project);
  const work = task.runs.findLast((r) => r.kind === "work");

  return (
    <main className={PAGE}>
      <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="max-w-[70ch]">
          <p className="text-[14px] text-ink-2"><Link className="text-st-blue hover:underline" href={`/projects/${project.id}`}>{project.name}</Link> / {task.id}</p>
          <div className="mt-3"><StatusChip status={task.status} /></div>
          <h1 className="display mt-1 text-[24px] font-semibold sm:text-[28px]">{task.title}</h1>
          <p className="mt-1.5 text-ink-2">Vai {task.role}, {task.cli} làm, {task.reviewer} review.</p>
          <details className="mt-2">
            <summary className="w-fit cursor-pointer py-1 text-[14px] text-st-blue">Mô tả giao cho agent</summary>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink-2">{task.goal}</p>
          </details>
        </div>
        <div className="flex w-full flex-col gap-5 sm:w-[340px]">
          <PullRequest task={task} project={project} />
          <TaskActions key={task.status} task={task} project={project} />
          <AssignCli task={task} project={project} />
        </div>
      </header>

      {note && <p className="max-w-[80ch] rounded-xl bg-st-amber/10 px-4 py-3 text-[14px] leading-snug ring-1 ring-st-amber/40">{note}</p>}

      <div className="elevated overflow-x-auto rounded-2xl bg-card px-5 py-4"><div className="min-w-[560px]"><Trail status={task.status} times={times(task)} size="lg" /></div></div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2.5">
        {[["Nhánh", task.branch ?? "chưa tạo"], ["Session", task.runs.findLast((r) => r.sessionId)?.sessionId ?? "chưa có"],
          ["Lần thử", `${task.attempts} / tối đa ${task.maxAttempts}`], ["Thời gian làm", work ? took(work) || "đang chạy" : "chưa chạy"],
          ["Commit merge", task.mergedSha?.slice(0, 10) ?? "chưa merge"]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-card px-3 py-2.5 ring-1 ring-ink/5">
            <dt className="text-[13px] text-ink-2">{k}</dt><dd className="mt-0.5 break-all font-mono text-[13px]">{v}</dd>
          </div>
        ))}
      </dl>

      <section>
        <h2 className="title mb-2.5 text-[18px] font-semibold">Thay đổi <span className="font-medium text-ink-2">{task.files.length} file, +{add} −{del}</span></h2>
        <DiffView task={task} />
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-3">
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title text-[18px] font-semibold">Tiêu chí nghiệm thu <span className="font-medium text-ink-2">{task.criteria.filter((c) => c.met).length}/{task.criteria.length}</span></h2>
            <Criteria task={task} />
          </section>
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title mb-2.5 text-[18px] font-semibold">Kiểm chứng <span className="text-[14px] font-medium text-ink-2">chạy thật, không dùng LLM</span></h2>
            <Checks task={task} />
          </section>
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title mb-2.5 text-[18px] font-semibold">Review</h2>
            {task.review ? <Review task={task} /> : <p className="text-[14px] text-ink-2">Chưa review.</p>}
          </section>
      </div>

      <section>
        <h2 className="title mb-2.5 text-[18px] font-semibold">Dòng sự kiện, lượt gần nhất</h2>
        <EventLog events={task.events} />
      </section>
    </main>
  );
}
