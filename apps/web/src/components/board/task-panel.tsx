"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Trail } from "@/components/trail";
import { Button } from "@/components/ui/button";
import { ActionError } from "@/components/load-state";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, useAction } from "@/lib/api";
import { clock, took, type LogKind, type LogLine, type Project, type Task } from "@/lib/view";
import { fade } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { CLI_NAME } from "@/lib/crew";
import { BotAvatar } from "@/components/bot";
import { StatusChip } from "@/components/kit";
import { AssignCli } from "./assign-cli";

type Tab = "overview" | "diff" | "log" | "review";

const EVENT_INK: Record<LogKind, string> = {
  init: "text-[#98989d]", read: "text-[#8fb4ff]", edit: "text-[#f2c45a]", bash: "text-[#7fd6a0]", result: "text-[#7fd6a0]", error: "text-[#ff8a7a]", system: "text-[#c7c7cc]", message: "text-[#d5ddee]", tool: "text-[#c7b3ff]",
};

const RUN_STATE = { queued: ["đang chờ", "text-ink-2"], succeeded: ["xong", "text-st-green-ink"], failed: ["lỗi", "text-st-red-ink"], running: ["đang chạy", "text-st-amber-ink"], paused: ["hết hạn mức", "text-st-amber-ink"] } as const;

const PR_STATE = { open: ["đang mở", "text-st-green-ink"], closed: ["đã đóng", "text-st-red-ink"], merged: ["đã merge", "text-st-blue"] } as const;

/** The task's pull request, or why it is missing. Shows nothing for a project without GitHub. */
export function PullRequest({ task, project }: { task: Task; project: Project }) {
  if (!project.github || (!task.pr && !task.prError)) return null;
  return (
    <div className="flex w-full flex-col gap-1.5 text-[14px]">
      {task.pr && (
        <p>
          <a className="font-semibold text-st-blue hover:underline" href={task.pr.url} target="_blank" rel="noreferrer">Pull request #{task.pr.number}</a>{" "}
          <span className={cn("font-semibold", PR_STATE[task.pr.state][1])}>{PR_STATE[task.pr.state][0]}</span>
        </p>
      )}
      {task.prError && <p className="rounded-xl bg-st-amber/10 px-3 py-2 leading-snug ring-1 ring-st-amber/40">{task.prError}<span className="block text-ink-2">App sẽ tự thử lại.</span></p>}
    </div>
  );
}

/** Everything a person can do to a task in its current state, with the server's refusal shown in place. */
export function TaskActions({ task, project }: { task: Task; project: Project }) {
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const act = (...args: [Parameters<typeof api.task>[2], Parameters<typeof api.task>[3]?]) => run(() => api.task(project.id, task.uid, ...args));
  const active = task.runs.findLast((r) => r.status === "running" || r.status === "queued");

  if (task.status === "awaiting_approval") {
    return (
      <div className="flex w-full flex-col gap-2.5">
        {asking && (
          <form className="flex flex-col gap-2.5" onSubmit={async (e) => { e.preventDefault(); if (await act("request-changes", { note })) setAsking(false); }}>
            <Label htmlFor={`ask-${task.uid}`} className="text-[14px] font-semibold">Bạn muốn sửa gì?</Label>
            <Textarea id={`ask-${task.uid}`} rows={3} autoFocus required maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className="rounded-xl bg-card text-[14px] leading-relaxed" />
            <p className="text-[13px] text-ink-2">{task.cli} làm lại trên cùng nhánh, còn {task.maxAttempts - task.attempts} lần thử.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !note.trim()}>Gửi yêu cầu sửa</Button>
              <Button type="button" variant="outline" onClick={() => setAsking(false)}>Huỷ</Button>
            </div>
          </form>
        )}
        {!asking && (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} title={project.github ? `Merge pull request vào ${project.baseBranch} trên GitHub` : `Merge vào ${project.baseBranch}`} onClick={() => act("approve")}>{busy ? "Đang merge…" : "Duyệt và merge"}</Button>
            <Button variant="outline" disabled={busy} onClick={() => setAsking(true)}>Yêu cầu sửa</Button>
          </div>
        )}
        <ActionError message={error} />
      </div>
    );
  }

  const single =
    (task.status === "running" || task.status === "reviewing") && active ? <Button variant="outline" disabled={busy} onClick={() => act("stop", { runId: active.id })}>Dừng lượt chạy</Button>
      : task.status === "failed" ? <Button disabled={busy} onClick={() => act("retry")}>Chạy lại</Button>
        : task.status === "paused" ? <Button disabled={busy} onClick={() => act("resume")}>Chạy tiếp</Button>
          : null;
  if (!single && !error) return null;
  return <div className="flex w-full flex-col items-start gap-2.5">{single}<ActionError message={error} /></div>;
}

const ACTIONABLE = new Set<Task["status"]>(["awaiting_approval", "running", "reviewing", "failed", "paused"]);

/** A note is worth a callout only while it explains why the task is not moving. */
export function stuckNote(task: Task, project: Project) {
  if (["awaiting_approval", "done", "ready", "running", "verifying", "reviewing"].includes(task.status)) return null;
  if (task.note || task.status !== "blocked") return task.note;
  const wait = task.dependsOn.filter((d) => project.tasks.find((x) => x.id === d)?.status !== "done");
  return `Bắt đầu khi ${wait.join(", ")} được merge.`;
}

export function TaskPanel({ task, project }: { task: Task; project: Project }) {
  const [tab, setTab] = useState<Tab>("overview");
  const note = stuckNote(task, project);
  const met = task.criteria.filter((c) => c.met === true).length;

  return (
    <div className="flex min-h-full flex-col">
      <div className="px-5 pt-6">
        <div className="flex items-center gap-2 pr-9"><StatusChip status={task.status} /><span className="font-mono text-[12px] text-ink-2">{task.id}</span></div>
        <h2 className="title mt-2 text-[18px] font-semibold">{task.title}</h2>
        <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-2"><BotAvatar kind={task.cli} size={28} /><span>Vai {task.role}. {CLI_NAME[task.cli]} làm, {CLI_NAME[task.reviewer]} review.</span></p>
        <Link className="mt-1.5 inline-block text-[13px] text-st-blue hover:underline" href={`/projects/${project.id}/tasks/${task.uid}`}>Mở trang chi tiết</Link>
        <div className="mt-5"><Trail status={task.status} /></div>
        <Segmented
          className="mt-5 flex w-full flex-nowrap [&>button]:flex-1 [&>button]:px-1"
          label="Phần chi tiết"
          value={tab}
          onChange={setTab}
          items={[
            { value: "overview", label: "Tổng quan" },
            { value: "diff", label: "Thay đổi", badge: task.files.length || undefined },
            { value: "log", label: "Log" },
            { value: "review", label: "Review" },
          ]}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="flex flex-1 flex-col gap-6 px-5 py-5">
          {tab === "overview" && (
            <>
              {note && <p className="rounded-xl bg-st-amber/10 px-3 py-2 text-[14px] leading-snug ring-1 ring-st-amber/40">{note}</p>}
              <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
                <dt className="text-ink-2">Nhánh</dt><dd className="font-mono text-[12.5px]">{task.branch ?? "chưa tạo"}</dd>
                <dt className="text-ink-2">Session</dt><dd className="break-all font-mono text-[12.5px]">{task.runs.findLast((r) => r.sessionId)?.sessionId ?? "chưa có"}</dd>
                <dt className="text-ink-2">Số lần</dt><dd>{task.attempts} / tối đa {task.maxAttempts}</dd>
                {task.mergedSha && (<><dt className="text-ink-2">Commit merge</dt><dd className="font-mono text-[12.5px]">{task.mergedSha.slice(0, 10)}</dd></>)}
              </dl>
              <PullRequest task={task} project={project} />
              <AssignCli key={task.uid} task={task} project={project} />
              <section>
                <h3 className="text-[15px] font-semibold">Tiêu chí nghiệm thu <span className="font-medium text-ink-2">{met}/{task.criteria.length}</span></h3>
                <Criteria task={task} />
              </section>
              <section>
                <h3 className="text-[15px] font-semibold">Kiểm chứng</h3>
                <Checks task={task} />
              </section>
              <section>
                <h3 className="text-[15px] font-semibold">Lượt chạy</h3>
                {task.runs.length ? (
                  <ol className="mt-2 flex flex-col gap-1.5">
                    {task.runs.map((r) => (
                      <li key={r.id} className="grid grid-cols-[1fr_auto] gap-x-2 rounded-xl bg-fill px-3 py-2 text-[13px]">
                        <span className="font-medium">{r.kind === "work" ? "Làm" : "Review"}, lần {r.attempt}</span>
                        <span className={cn("font-semibold", RUN_STATE[r.status][1])}>{RUN_STATE[r.status][0]}</span>
                        <span className="text-ink-2">{r.cli}, bắt đầu {clock(r.startedAt)}</span><span className="text-ink-2">{took(r)}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-2 text-[14px] text-ink-2">Chưa có lượt chạy nào.</p>}
              </section>
            </>
          )}

          {tab === "diff" && (task.files.length ? (
            <>
              <p className="text-[14px]">{task.files.length} file thay đổi, +{task.files.reduce((s, f) => s + f.add, 0)} −{task.files.reduce((s, f) => s + f.del, 0)} dòng{task.branch && ` trên ${task.branch}`}</p>
              <ul className="overflow-hidden rounded-xl bg-fill">
                {task.files.map((f) => (
                  <li key={f.path} className="flex items-center gap-2.5 border-b border-hair px-3 py-2 font-mono text-[12.5px] last:border-0">
                    <span className="flex-1 break-all">{f.path}</span>
                    <span className="text-st-green-ink">+{f.add}</span><span className="text-st-red-ink">−{f.del}</span>
                    <DiffBar add={f.add} del={f.del} />
                  </li>
                ))}
              </ul>
              <p className="text-[13px] text-ink-2">Merge vào {project.baseBranch} khi bạn duyệt.</p>
            </>
          ) : <p className="text-ink-2">Chưa có thay đổi nào trên nhánh này.</p>)}

          {tab === "log" && (
            <>
              <p className="text-[13px] text-ink-2">Các sự kiện gần nhất đọc trực tiếp từ CLI.</p>
              <EventLog events={task.events} />
            </>
          )}

          {tab === "review" && (task.review ? <Review task={task} /> : <p className="text-ink-2">Chưa review. {task.reviewer} sẽ review sau khi kiểm chứng đạt.</p>)}
        </motion.div>
      </AnimatePresence>

      {ACTIONABLE.has(task.status) && <div className="sticky bottom-0 border-t bg-card border-hair px-5 py-4"><TaskActions key={task.status} task={task} project={project} /></div>}
    </div>
  );
}

export function Checks({ task }: { task: Task }) {
  return task.checks.length ? (
    <ul className="mt-2 flex flex-col gap-1.5">
      {task.checks.map((c) => (
        <li key={c.name} className={cn("flex items-baseline gap-2.5 rounded-xl px-3 py-1.5 text-[13px] ring-1", c.ok ? "ring-st-green/40" : "bg-st-red/5 ring-st-red")}>
          <span className={cn("font-semibold", c.ok ? "text-st-green-ink" : "text-st-red-ink")}>{c.ok ? "✓" : "✗"}</span>
          <span className="flex-1 font-mono text-[13px]">npm {c.name === "test" || c.name === "install" ? c.name : `run ${c.name}`}</span>
          <span className="text-ink-2">{c.detail}</span>
        </li>
      ))}
    </ul>
  ) : <p className="mt-2 text-[14px] text-ink-2">Chưa chạy. Test, lint, build chạy thật sau khi agent làm xong.</p>;
}

export function Criteria({ task }: { task: Task }) {
  // One sentence repeated under every criterion proves nothing about any of them.
  const shared = task.criteria.length > 1 && new Set(task.criteria.map((c) => c.proof)).size === 1;
  return (
    <ul className="mt-2 flex flex-col gap-2">
      {task.criteria.map((c) => (
        <li key={c.text} className="flex gap-2 text-[14px] leading-snug">
          <span aria-label={c.met === null ? "chưa đánh giá" : c.met ? "đạt" : "chưa đạt"}
            className={cn("w-4 shrink-0 font-semibold", c.met === null ? "text-ink-3" : c.met ? "text-st-green-ink" : "text-st-red-ink")}>
            {c.met === null ? "○" : c.met ? "✓" : "✗"}
          </span>
          {c.met === false ? (
            <div className="min-w-0 flex-1">
              <p>{c.text}</p>
              <dl className="mt-1.5 flex flex-col gap-1.5 rounded-xl bg-st-red/5 px-3 py-2 text-[13px] ring-1 ring-st-red/40">
                <div><dt className="font-semibold text-st-red-ink">Vì sao chưa đạt</dt><dd className="break-words">{c.proof || "Reviewer không nêu lý do. Xem thêm ở phần Review."}</dd></div>
                {c.fix && <div><dt className="font-semibold">Cần sửa</dt><dd className="break-words">{c.fix}</dd></div>}
              </dl>
            </div>
          ) : <span>{c.text}{c.proof && !shared && <span className="block font-mono text-[12px] text-ink-2">{c.proof}</span>}</span>}
        </li>
      ))}
    </ul>
  );
}

export function DiffBar({ add, del }: { add: number; del: number }) {
  const n = Math.min(5, Math.max(1, Math.round((add + del) / 25)));
  const g = Math.round((n * add) / (add + del || 1));
  return (
    <span aria-hidden className="flex gap-px">
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={cn("h-2.5 w-1.5 rounded-[2px]", i < g ? "bg-st-green" : i < n ? "bg-st-red" : "bg-ink/10")} />
      ))}
    </span>
  );
}

export function EventLog({ events }: { events: LogLine[] }) {
  if (!events.length) return <p className="text-ink-2">Chưa có sự kiện.</p>;
  return (
    <div className="@container"><ol className="flex flex-col gap-1.5 rounded-xl bg-code p-3 font-mono text-[12.5px] leading-relaxed text-[#d5ddee]">
      {events.map((e, i) => (
        <li key={i} className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-2 @lg:grid-cols-[88px_64px_minmax(0,1fr)]">
          <span className="text-[#98989d]">{e.t}</span><span className={EVENT_INK[e.kind]}>{e.kind}</span><span className="col-span-2 whitespace-pre-wrap break-words @lg:col-span-1">{e.text}</span>
        </li>
      ))}
    </ol></div>
  );
}

export function Review({ task }: { task: Task }) {
  const r = task.review!;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-[14px]">
        <span className={cn("rounded-lg px-2 py-0.5 font-semibold text-card", r.pass ? "bg-st-green-ink" : "bg-st-red-ink")}>{r.pass ? "Đạt" : "Chưa đạt"}</span>
        bởi {task.runs.findLast((x) => x.kind === "review" && x.status === "succeeded")?.cli ?? task.reviewer}
      </p>
      <ul className="flex flex-col gap-2">
        {r.comments.map((c, i) => (
          <li key={i} className={cn("rounded-xl bg-fill px-3 py-2.5 text-[13.5px] leading-snug", c.blocking && "ring-1 ring-st-red")}>
            {c.where && <span className="block font-mono text-[12px] text-ink-2">{c.where}</span>}{c.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
