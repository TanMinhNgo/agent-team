"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { COL_W, NODE_H, NODE_W, ROW_H, layoutDag } from "@/lib/dag-layout";
import type { Project, Task, TaskStatus, queues as Queues } from "@/lib/mock";
import { PIPELINE, STATUS } from "@/lib/status";

// Side states sit at the pipeline step they branched from.
const PIPELINE_INDEX: Partial<Record<TaskStatus, number>> = { blocked: 0, changes_requested: 2, paused: 2, failed: 2 };

function Lamp({ status, size = 12 }: { status: TaskStatus; size?: number }) {
  const m = STATUS[status];
  const style = { width: size, height: size, "--lamp": `var(--color-${m.lamp})` } as CSSProperties;
  return (
    <span
      aria-hidden
      style={style}
      className={`inline-block shrink-0 rounded-full border-2 border-[var(--lamp)] ${m.hollow ? "bg-transparent" : "bg-[var(--lamp)]"} ${m.live ? "lamp-live" : ""}`}
    />
  );
}

export function Board({ projects, queues }: { projects: Project[]; queues: typeof Queues }) {
  const [projectId, setProjectId] = useState(projects[0]!.id);
  const project = projects.find((p) => p.id === projectId)!;
  const [selectedId, setSelectedId] = useState<string | null>(
    project.tasks.find((t) => t.status === "awaiting_approval")?.id ?? null,
  );
  const selected = project.tasks.find((t) => t.id === selectedId) ?? null;
  const gates = project.tasks.filter((t) => t.status === "awaiting_approval");

  function openProject(id: string) {
    setProjectId(id);
    setSelectedId(null);
  }

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)_360px]">
      {/* Project rail */}
      <nav aria-label="Dự án" className="flex flex-col gap-1 border-ink/15 bg-enamel-deep p-4 lg:border-r">
        <p className="mb-3 font-label text-lg font-bold tracking-tight">Agent Team</p>
        {projects.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => openProject(p.id)}
            aria-current={p.id === projectId ? "page" : undefined}
            className="rounded-[3px] px-3 py-2 text-left text-[15px] leading-snug hover:bg-plate/60 aria-[current=page]:bg-plate aria-[current=page]:font-semibold"
          >
            {p.name}
            <span className="block text-[13px] font-normal text-ink-soft">
              {p.phase === "plan_review" ? "Chờ bạn duyệt plan" : `${p.tasks.filter((t) => t.status === "done").length}/${p.tasks.length} task xong`}
            </span>
          </button>
        ))}
        <button type="button" className="mt-3 rounded-[3px] border border-dashed border-ink/35 px-3 py-2 text-left text-[15px] text-ink-soft hover:border-ink hover:text-ink">
          Giao ý tưởng mới cho Lead
        </button>
      </nav>

      {/* Mimic panel */}
      <main className="min-w-0 p-5 lg:p-6">
        <header className="max-w-[70ch]">
          <h1 className="font-label text-[2rem] font-bold leading-tight tracking-tight">{project.name}</h1>
          <p className="mt-1 text-ink-soft">{project.idea}</p>
        </header>

        <section aria-label="Hàng đợi CLI" className="mt-6 flex flex-wrap gap-x-6 gap-y-3">
          {queues.map((q) => (
            <div key={q.cli} className="flex items-center gap-2" title={q.paused}>
              <span className="font-label text-[15px] font-semibold">{q.cli}</span>
              <span className="flex gap-1" aria-label={`${q.busy}/${q.capacity} đang chạy${q.paused ? ", tạm dừng" : ""}`}>
                {Array.from({ length: q.capacity }, (_, i) => (
                  <span
                    key={i}
                    className={`h-3 w-5 rounded-[2px] border ${
                      q.paused ? "border-lamp-red bg-[repeating-linear-gradient(135deg,var(--color-lamp-red)_0_2px,transparent_2px_5px)]"
                      : i < q.busy ? "border-lamp-amber bg-lamp-amber" : "border-ink/30"
                    }`}
                  />
                ))}
              </span>
              {q.paused && <span className="text-[13px] text-lamp-red">{q.paused}</span>}
            </div>
          ))}
        </section>

        {project.phase === "plan_review" ? (
          <div className="mt-6 flex max-w-[70ch] flex-wrap items-center gap-3 rounded-[3px] border-2 border-lamp-blue bg-paper p-4">
            <p className="min-w-[24ch] flex-1">
              Lead đề xuất {project.tasks.length} task. Xem sơ đồ, mở từng task để đọc tiêu chí nghiệm thu, rồi duyệt để bắt đầu chạy.
            </p>
            <button type="button" className="rounded-[3px] bg-lamp-blue px-4 py-2 font-semibold text-white hover:brightness-110">Duyệt plan</button>
            <button type="button" className="rounded-[3px] border border-ink/30 px-4 py-2 hover:border-ink">Yêu cầu Lead lập lại</button>
          </div>
        ) : gates.length > 0 && (
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <span className="text-ink-soft">Chờ bạn duyệt:</span>
            {gates.map((t) => (
              <button key={t.id} type="button" onClick={() => setSelectedId(t.id)}
                className="flex items-center gap-2 rounded-[3px] border-2 border-lamp-blue bg-paper px-3 py-1 font-medium hover:bg-plate">
                <Lamp status={t.status} size={10} /> {t.id} {t.title}
              </button>
            ))}
          </div>
        )}

        <TrackDiagram tasks={project.tasks} selectedId={selectedId} onSelect={setSelectedId} />
      </main>

      {/* Task detail */}
      <aside aria-label="Chi tiết task" className="border-ink/15 bg-paper lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-l">
        {selected ? <TaskPanel task={selected} tasks={project.tasks} /> : (
          <p className="p-6 text-ink-soft">Chọn một task trên sơ đồ để xem tiêu chí, kết quả kiểm chứng và log.</p>
        )}
      </aside>
    </div>
  );
}

function TrackDiagram({ tasks, selectedId, onSelect }: { tasks: Task[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const { placed, edges, width, height } = layoutDag(tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const cols = Math.max(...placed.map((p) => p.col)) + 1;

  return (
    <section aria-label="Sơ đồ task" className="mt-8 overflow-x-auto rounded-[4px] bg-enamel-deep/60 p-4 shadow-[inset_0_1px_3px_rgb(29_43_54/0.18)]">
      <div className="relative" style={{ width, height: height + 28 }}>
        {Array.from({ length: cols }, (_, c) => (
          <span key={c} className="absolute top-0 font-label text-[13px] font-semibold text-ink-soft" style={{ left: c * COL_W }}>
            {c === 0 ? "Không phụ thuộc" : `Bậc ${c}`}
          </span>
        ))}
        <svg className="absolute left-0 top-7" width={width} height={height} aria-hidden>
          {edges.map((e) => {
            const live = byId.get(e.from)?.status === "done";
            return (
              <path key={`${e.from}-${e.to}`} d={e.path} fill="none" strokeWidth={live ? 3 : 2}
                stroke={live ? "var(--color-lamp-green)" : "var(--color-track)"} strokeDasharray={live ? undefined : "6 5"} />
            );
          })}
        </svg>
        <ol className="contents">
          {placed.map((p) => {
            const t = byId.get(p.id)!;
            const gate = t.status === "awaiting_approval";
            return (
              <li key={t.id} className="absolute" style={{ left: p.x, top: p.y + 28, width: NODE_W, height: NODE_H }}>
                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  aria-pressed={t.id === selectedId}
                  className={`flex h-full w-full flex-col justify-between rounded-[3px] border bg-plate px-3 py-2 text-left hover:bg-paper aria-pressed:outline-2 aria-pressed:outline-ink ${
                    gate ? "border-lamp-blue shadow-[0_0_0_3px_var(--color-paper),0_0_0_5px_var(--color-lamp-blue)]" : "border-ink/20"
                  } ${t.status === "draft" ? "border-dashed" : ""}`}
                >
                  <span className="flex items-start gap-2">
                    <Lamp status={t.status} />
                    <span className="line-clamp-2 text-[14.5px] font-medium leading-tight">
                      <span className="mr-1 text-ink-soft">{t.id}</span>{t.title}
                    </span>
                  </span>
                  <span className="flex items-baseline justify-between font-label text-[13px] text-ink-soft">
                    <span>{STATUS[t.status].label}</span>
                    <span>{t.cli}{t.attempts > 1 && `, lần ${t.attempts}/${t.maxAttempts}`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="sr-only">Mỗi cột là một bậc phụ thuộc; đường liền màu xanh nghĩa là task phía trước đã xong.</p>
    </section>
  );
}

function TaskPanel({ task, tasks }: { task: Task; tasks: Task[] }) {
  const step = PIPELINE.findIndex((s) => s.status === task.status);
  const at = step >= 0 ? step : PIPELINE_INDEX[task.status] ?? 0;
  const waitingOn = task.dependsOn.filter((d) => tasks.find((t) => t.id === d)?.status !== "done");
  const lastRun = task.runs.at(-1);

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-7 p-6">
        <header>
          <p className="flex items-center gap-2 font-label text-[15px] font-semibold">
            <Lamp status={task.status} /> {STATUS[task.status].label}
          </p>
          <h2 className="mt-2 font-label text-2xl font-bold leading-tight tracking-tight">
            <span className="text-ink-soft">{task.id}</span> {task.title}
          </h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Vai {task.role}. {task.cli} làm, {task.reviewer} review.
          </p>
        </header>

        {task.note && <p className="rounded-[3px] border-l-4 border-lamp-amber bg-plate px-3 py-2 text-[15px]">{task.note}</p>}
        {waitingOn.length > 0 && task.status === "blocked" && (
          <p className="text-[15px]">Bắt đầu khi {waitingOn.join(", ")} được merge.</p>
        )}

        <section aria-label="Tiến trình">
          <ol className="flex">
            {PIPELINE.map((s, i) => (
              <li key={s.status} className="flex flex-1 flex-col items-center gap-1 text-center">
                <span className="flex w-full items-center">
                  <span className={`h-[3px] flex-1 ${i === 0 ? "invisible" : i <= at ? "bg-ink" : "bg-ink/20"}`} />
                  <span className={`h-3 w-3 rounded-full border-2 ${i < at ? "border-ink bg-ink" : i === at ? "border-ink bg-paper ring-4 ring-ink/15" : "border-ink/25 bg-paper"}`} />
                  <span className={`h-[3px] flex-1 ${i === PIPELINE.length - 1 ? "invisible" : i < at ? "bg-ink" : "bg-ink/20"}`} />
                </span>
                <span className={`font-label text-[12px] leading-tight ${i === at ? "font-semibold" : "text-ink-soft"}`}>{s.label}</span>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h3 className="font-label text-[17px] font-semibold">Tiêu chí nghiệm thu</h3>
          <ul className="mt-2 space-y-2">
            {task.criteria.map((c) => (
              <li key={c.text} className="flex gap-2 text-[15px] leading-snug">
                <span aria-label={c.met === null ? "chưa đánh giá" : c.met ? "đạt" : "chưa đạt"}
                  className={`w-4 shrink-0 font-semibold ${c.met === null ? "text-ink/35" : c.met ? "text-lamp-green" : "text-lamp-red"}`}>
                  {c.met === null ? "○" : c.met ? "✓" : "✗"}
                </span>
                {c.text}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className="font-label text-[17px] font-semibold">Kiểm chứng</h3>
          {task.checks.length ? (
            <ul className="mt-2 flex gap-2">
              {task.checks.map((c) => (
                <li key={c.name} className={`rounded-[3px] border px-2 py-1 font-mono text-[13px] ${c.ok ? "border-lamp-green/50" : "border-lamp-red bg-lamp-red/10"}`}>
                  {c.ok ? "✓" : "✗"} {c.name} {c.seconds}s
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-[15px] text-ink-soft">Chưa chạy. Test, lint, build chạy thật sau khi agent làm xong.</p>}
        </section>

        <section>
          <h3 className="font-label text-[17px] font-semibold">Lượt chạy</h3>
          {task.runs.length ? (
            <div className="mt-2 space-y-2">
              {task.runs.map((r) => (
                <details key={r.id} open={r === lastRun} className="rounded-[3px] border border-ink/15 bg-plate">
                  <summary className="cursor-pointer px-3 py-2 text-[15px]">
                    {r.kind === "work" ? "Làm" : "Review"} bởi {r.cli}, lần {r.attempt}, lúc {r.startedAt}
                    <span className={`ml-2 ${r.status === "failed" ? "text-lamp-red" : r.status === "running" ? "text-lamp-amber" : "text-ink-soft"}`}>
                      {{ running: "đang chạy", succeeded: "xong", failed: "lỗi", paused: "tạm dừng" }[r.status]}
                    </span>
                  </summary>
                  <pre className="whitespace-pre-wrap break-words border-t border-ink/10 bg-ink px-3 py-2 font-mono text-[12.5px] leading-relaxed text-plate">
                    {r.log.join("\n")}
                  </pre>
                </details>
              ))}
            </div>
          ) : <p className="mt-2 text-[15px] text-ink-soft">Chưa có lượt chạy nào.</p>}
        </section>
      </div>

      <Actions status={task.status} cli={task.cli} />
    </div>
  );
}

function Actions({ status, cli }: { status: TaskStatus; cli: string }) {
  const primary = "rounded-[3px] bg-lamp-blue px-4 py-2 font-semibold text-white hover:brightness-110";
  const secondary = "rounded-[3px] border border-ink/30 px-4 py-2 hover:border-ink";
  const buttons: Partial<Record<TaskStatus, ReactNode>> = {
    awaiting_approval: (<><button type="button" className={primary}>Duyệt và merge</button><button type="button" className={secondary}>Yêu cầu sửa</button></>),
    running: <button type="button" className={secondary}>Dừng lượt chạy</button>,
    failed: <button type="button" className={primary}>Chạy lại</button>,
    paused: <button type="button" className={secondary}>Mở lại hàng đợi {cli} ngay</button>,
  };
  if (!buttons[status]) return null;
  return <div className="sticky bottom-0 flex gap-2 border-t border-ink/15 bg-paper p-4">{buttons[status]}</div>;
}
