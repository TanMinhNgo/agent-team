"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { StatusLabel } from "@/components/lamp";
import { Segmented } from "@/components/segmented";
import { Trail } from "@/components/trail";
import { Button } from "@/components/ui/button";
import type { Project, Task, TaskEvent } from "@/lib/mock";
import { fade } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Tab = "overview" | "diff" | "log" | "review";

export const EVENT_INK: Record<TaskEvent["kind"], string> = {
  init: "text-[#98989d]", read: "text-[#8fb4ff]", edit: "text-[#f2c45a]", bash: "text-[#7fd6a0]", result: "text-[#7fd6a0]", error: "text-[#ff8a7a]", system: "text-[#c7c7cc]",
};

const RUN_STATE = { ok: ["xong", "text-st-green-ink"], failed: ["lỗi", "text-st-red-ink"], running: ["đang chạy", "text-st-amber-ink"], paused: ["tạm dừng", "text-st-amber-ink"] } as const;

export function TaskActions({ task, base, onAsk }: { task: Task; base: string; onAsk?: () => void }) {
  const big = "h-11 rounded-xl px-4 text-[15px]";
  const by: Partial<Record<Task["status"], React.ReactNode>> = {
    awaiting_approval: (<><Button className={big} title={`Merge vào ${base}`}>Duyệt và merge</Button><Button variant="outline" className={big} onClick={onAsk}>Yêu cầu sửa</Button></>),
    running: <Button variant="outline" className={big}>Dừng lượt chạy</Button>,
    failed: <Button className={big}>Chạy lại</Button>,
    paused: (<><Button variant="outline" className={big}>Mở lại hàng đợi {task.cli} ngay</Button><Button variant="ghost" className={big}>Chuyển sang CLI khác</Button></>),
    changes_requested: <Button className={big}>Chạy lại ngay</Button>,
  };
  return by[task.status] ?? null;
}

function blockedNote(task: Task, project: Project) {
  if (task.note || task.status !== "blocked") return task.note;
  const wait = task.dependsOn.filter((d) => project.tasks.find((x) => x.id === d)?.status !== "done");
  return `Bắt đầu khi ${wait.join(", ")} được merge. Worktree sẽ tạo lúc đó.`;
}

export function TaskPanel({ task, project }: { task: Task; project: Project }) {
  const [tab, setTab] = useState<Tab>("overview");
  const note = blockedNote(task, project);
  const actions = TaskActions({ task, base: project.base });
  const met = task.criteria.filter((c) => c.met === true).length;

  return (
    <div className="flex min-h-full flex-col">
      <div className="px-6 pt-6">
        <StatusLabel status={task.status} />
        <h2 className="title mt-2 text-2xl font-bold"><span className="text-ink-2">{task.id}</span> {task.title}</h2>
        <p className="mt-1 text-[15px] text-ink-2">
          Vai {task.role}. {task.cli} làm, {task.reviewer} review.{" "}
          <Link className="text-st-blue hover:underline" href={`/projects/${project.id}/tasks/${task.id}`}>Mở trang chi tiết</Link>
        </p>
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
        <motion.div key={tab} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade} className="flex flex-1 flex-col gap-6 px-6 py-5">
          {tab === "overview" && (
            <>
              {note && <p className="rounded-xl bg-st-amber/10 px-3 py-2 text-[15px] leading-snug ring-1 ring-st-amber/40">{note}</p>}
              <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[14px]">
                <dt className="text-ink-2">Nhánh</dt><dd className="font-mono text-[12.5px]">{task.branch ?? "chưa tạo"}</dd>
                <dt className="text-ink-2">Worktree</dt><dd className="font-mono text-[12.5px]">{task.branch ? `C:\\agw\\${task.id}` : "chưa tạo"}</dd>
                <dt className="text-ink-2">Session</dt><dd className="font-mono text-[12.5px]">{task.session ?? "chưa có"}</dd>
                <dt className="text-ink-2">Số lần</dt><dd>{task.attempts} / tối đa {task.maxAttempts}</dd>
                {task.mergedSha && (<><dt className="text-ink-2">Commit merge</dt><dd className="font-mono text-[12.5px]">{task.mergedSha}</dd></>)}
              </dl>
              <section>
                <h3 className="text-[17px] font-semibold">Tiêu chí nghiệm thu <span className="font-medium text-ink-2">{met}/{task.criteria.length}</span></h3>
                <Criteria task={task} />
              </section>
              <section>
                <h3 className="text-[17px] font-semibold">Kiểm chứng</h3>
                {task.checks.length ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {task.checks.map((c) => (
                      <li key={c.name} className={cn("flex items-baseline gap-2.5 rounded-xl px-3 py-1.5 text-[14px] ring-1", c.ok ? "ring-st-green/40" : "bg-st-red/5 ring-st-red")}>
                        <span className={cn("font-semibold", c.ok ? "text-st-green-ink" : "text-st-red-ink")}>{c.ok ? "✓" : "✗"}</span>
                        <span className="flex-1 font-mono text-[13px]">npm {c.name === "test" ? "test" : `run ${c.name}`}</span>
                        <span className="text-ink-2">{c.detail}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-[15px] text-ink-2">Chưa chạy. Test, lint, build chạy thật trong worktree sau khi agent làm xong.</p>}
              </section>
              <section>
                <h3 className="text-[17px] font-semibold">Lượt chạy</h3>
                {task.runs.length ? (
                  <ol className="mt-2 flex flex-col gap-1.5">
                    {task.runs.map((r, i) => (
                      <li key={i} className="grid grid-cols-[1fr_auto] gap-x-2 rounded-xl bg-fill px-3 py-2 text-[14px]">
                        <span className="font-medium">{r.kind === "work" ? "Làm" : "Review"}, lần {r.attempt}</span>
                        <span className={cn("font-semibold", RUN_STATE[r.status][1])}>{RUN_STATE[r.status][0]}</span>
                        <span className="text-ink-2">{r.cli}, bắt đầu {r.startedAt}</span><span className="text-ink-2">{r.took}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-2 text-[15px] text-ink-2">Chưa có lượt chạy nào.</p>}
              </section>
            </>
          )}

          {tab === "diff" && (task.files.length ? (
            <>
              <p className="text-[15px]">{task.files.length} file thay đổi, +{task.files.reduce((s, f) => s + f.add, 0)} −{task.files.reduce((s, f) => s + f.del, 0)} dòng trên {task.branch}</p>
              <ul className="overflow-hidden rounded-xl bg-fill">
                {task.files.map((f) => (
                  <li key={f.path} className="flex items-center gap-2.5 border-b border-hair px-3 py-2 font-mono text-[12.5px] last:border-0">
                    <span className="flex-1 break-all">{f.path}</span>
                    <span className="text-st-green-ink">+{f.add}</span><span className="text-st-red-ink">−{f.del}</span>
                    <DiffBar add={f.add} del={f.del} />
                  </li>
                ))}
              </ul>
              <p className="text-[14px] text-ink-2">Merge vào {project.base} khi bạn duyệt. Không có xung đột với nhánh gốc hiện tại.</p>
            </>
          ) : <p className="text-ink-2">Chưa có thay đổi nào trên nhánh này.</p>)}

          {tab === "log" && (
            <>
              <p className="text-[14px] text-ink-2">Sự kiện của lượt chạy gần nhất, đọc từ stream-json của CLI. Log thô lưu ở logs\{task.id}\run-{task.attempts}.ndjson.</p>
              <EventLog events={task.events} />
            </>
          )}

          {tab === "review" && (task.review ? <Review task={task} /> : <p className="text-ink-2">Chưa review. {task.reviewer} sẽ review sau khi kiểm chứng đạt.</p>)}
        </motion.div>
      </AnimatePresence>

      {actions && <div className="material-light sticky bottom-0 flex flex-wrap gap-2 border-t border-hair px-6 py-4">{actions}</div>}
    </div>
  );
}

export function Criteria({ task }: { task: Task }) {
  return (
    <ul className="mt-2 flex flex-col gap-2">
      {task.criteria.map((c) => (
        <li key={c.text} className="flex gap-2 text-[15px] leading-snug">
          <span aria-label={c.met === null ? "chưa đánh giá" : c.met ? "đạt" : "chưa đạt"}
            className={cn("w-4 shrink-0 font-semibold", c.met === null ? "text-ink-3" : c.met ? "text-st-green-ink" : "text-st-red-ink")}>
            {c.met === null ? "○" : c.met ? "✓" : "✗"}
          </span>
          <span>{c.text}{c.proof && <span className="block font-mono text-[12px] text-ink-2">{c.proof}</span>}</span>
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
        <span key={i} className={cn("h-2.5 w-1.5 rounded-[2px]", i < g ? "bg-st-green" : i < n ? "bg-st-red" : "bg-black/10")} />
      ))}
    </span>
  );
}

export function EventLog({ events }: { events: TaskEvent[] }) {
  if (!events.length) return <p className="text-ink-2">Chưa có sự kiện.</p>;
  return (
    <ol className="flex flex-col gap-1 rounded-xl bg-code p-3 font-mono text-[12.5px] leading-relaxed text-[#f2f2f7]">
      {events.map((e, i) => (
        <li key={i} className="grid grid-cols-[72px_64px_1fr] gap-2">
          <span className="text-[#98989d]">{e.t}</span><span className={EVENT_INK[e.kind]}>{e.kind}</span><span className="break-words">{e.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function Review({ task }: { task: Task }) {
  const r = task.review!;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-[15px]">
        <span className={cn("rounded-lg px-2 py-0.5 font-semibold text-white", r.pass ? "bg-st-green-ink" : "bg-st-red-ink")}>{r.pass ? "Đạt" : "Chưa đạt"}</span>
        bởi {task.reviewer}, review.md
      </p>
      <ul className="flex flex-col gap-2">
        {r.comments.map((c) => (
          <li key={c.where} className={cn("rounded-xl bg-fill px-3 py-2.5 text-[14.5px] leading-snug", c.blocking && "ring-1 ring-st-red")}>
            <span className="block font-mono text-[12px] text-ink-2">{c.where}</span>{c.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
