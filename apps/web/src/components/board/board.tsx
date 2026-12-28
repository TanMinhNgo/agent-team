"use client";

import { ChartGantt, KanbanSquare, LayoutDashboard, List, Workflow, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { CliKind, type StatusView } from "@agent-team/shared";
import { useCallback, useState } from "react";
import { AskLead } from "@/components/ask-lead";
import { Bot, BotAvatar } from "@/components/bot";
import { CARD, H2, Meter, ProjectMark, StatusChip } from "@/components/kit";
import { Lamp } from "@/components/lamp";
import { LoadState } from "@/components/load-state";
import { Pick } from "@/components/pick";
import { Segmented } from "@/components/segmented";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useProject, useStatus } from "@/lib/api";
import { CLI_NAME } from "@/lib/crew";
import { inbox } from "@/lib/inbox";
import { STATUS, SUMMARY_ORDER, TONE } from "@/lib/status";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { clock, leadStopped, toProject, type Project, type Task } from "@/lib/view";
import { ConnectGithub } from "./connect-github";
import { Kanban } from "./kanban";
import { TaskPanel } from "./task-panel";
import { Timeline } from "./timeline";
import { TrackDiagram } from "./track-diagram";

const ANY = "Mọi CLI";
type View = "overview" | "board" | "list" | "timeline" | "graph";
const VIEWS = [
  ["overview", "Tổng quan", LayoutDashboard], ["board", "Bảng", KanbanSquare], ["list", "Danh sách", List], ["timeline", "Dòng thời gian", ChartGantt], ["graph", "Phụ thuộc", Workflow],
] as const;

export function BoardPage({ id }: { id: string }) {
  const { data, error } = useProject(id);
  const { data: status } = useStatus();
  if (!data) return <LoadState error={error} />;
  return <Board project={toProject(data)} queues={status?.queues ?? []} />;
}

function LeadPlanning({ project }: { project: Project }) {
  const stopped = leadStopped(project);
  return (
    <div className={cn(CARD, "flex max-w-[760px] gap-5 p-5")} aria-live="polite">
      <Bot kind={project.leadCli} state={stopped ? "alert" : "planning"} size={92} />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p className="text-[15px] font-semibold">{CLI_NAME[project.leadCli]} {stopped ? "đã dừng, chưa có plan" : "đang chia việc thành các task"}</p>
        <p className="leading-relaxed text-ink-2">{stopped ?? "Lead đọc ý tưởng và repo rồi đề xuất danh sách task. Trang này tự cập nhật khi có plan."}</p>
        {stopped && <AskLead projectId={project.id} />}
      </div>
    </div>
  );
}

function Overview({ project, queues, onSelect }: { project: Project; queues: StatusView["queues"]; onSelect: (id: string) => void }) {
  const [connecting, setConnecting] = useState(false);
  const counts = SUMMARY_ORDER.map((s) => ({ s, n: project.tasks.filter((t) => t.status === s).length })).filter((c) => c.n);
  const todo = inbox([project]).filter((i) => i.task);
  const done = project.tasks.filter((t) => t.status === "done").length;
  return (
    <>
      {connecting && !project.github && <ConnectGithub projectId={project.id} onDone={() => setConnecting(false)} />}
      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-label="Tiến độ" className={cn(CARD, "flex min-w-0 flex-col gap-4 p-5")}>
          <p className="line-clamp-4 leading-relaxed" title={project.idea}>{project.idea}</p>
          {counts.length > 0 && (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-2.5 flex-1 gap-0.5 overflow-hidden rounded-full bg-fill">
                  {counts.map(({ s, n }) => <span key={s} title={STATUS[s].label} className="h-full" style={{ flexGrow: n, background: TONE[STATUS[s].tone].lamp }} />)}
                </div>
                <span className="font-semibold tabular-nums">{done}/{project.tasks.length} đã merge</span>
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                {counts.map(({ s, n }) => <li key={s} className="flex items-center gap-1.5"><Lamp status={s} className="size-2.5" /><span className="font-semibold">{n}</span> {STATUS[s].label}</li>)}
              </ul>
            </>
          )}
          <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
            {([["Lead", CLI_NAME[project.leadCli]], ["Nhánh gốc", project.baseBranch], ["Tạo lúc", clock(project.createdAt)], ["Thư mục", project.repoPath]] as const).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-[12px] text-ink-2">{k}</dt><dd className="font-semibold break-words">{v}</dd></div>)}
            <div className="min-w-0"><dt className="text-[12px] text-ink-2">GitHub</dt><dd className="font-semibold break-words">{project.github
              ? <a className="text-st-blue hover:underline" href={`https://github.com/${project.github}/pulls`} target="_blank" rel="noreferrer">{project.github}</a>
              : <button type="button" className="text-st-blue hover:underline" aria-expanded={connecting} onClick={() => setConnecting((v) => !v)}>Kết nối repo</button>}</dd></div>
          </dl>
        </section>

        <section aria-label="Hàng đợi CLI" className={cn(CARD, "flex min-w-0 flex-col gap-3 p-5")}>
          <h2 className={H2}>Hàng đợi CLI</h2>
          {queues.map((q) => {
            const here = project.tasks.filter((t) => t.runs.some((r) => r.status === "running" && r.cli === q.cli)).map((t) => t.id);
            return (
              <div key={q.cli} className={cn("flex items-center gap-3", `c-${q.cli}`)}>
                <BotAvatar kind={q.cli} state={q.paused ? "paused" : q.running ? "coding" : "idle"} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2 text-[13px]"><span className="font-semibold">{CLI_NAME[q.cli]}</span><span className={q.paused ? "text-st-red-ink" : "text-ink-2"}>{q.paused ? "Hết hạn mức" : here.length ? `đang chạy ${here.join(", ")}` : q.waiting ? `${q.waiting} lượt chờ` : "rảnh"}</span></p>
                  <Meter value={q.running} total={q.capacity} className="mt-1.5" />
                </div>
                <span className="w-9 text-right text-[12px] text-ink-2 tabular-nums">{q.running}/{q.capacity}</span>
              </div>
            );
          })}
        </section>

        <section className={cn(CARD, "min-w-0 p-5")}>
          <h2 className={cn(H2, "mb-2")}>Cần bạn xử lý</h2>
          {todo.length ? (
            <ul className="flex flex-col">
              {todo.map((i) => (
                <li key={i.key} className="border-t first:border-0">
                  <button type="button" onClick={() => onSelect(i.task!.id)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-fill">
                    <BotAvatar kind={i.task!.cli} size={36} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{i.title}</span><span className="line-clamp-2 text-[13px] text-ink-2">{i.why}</span></span>
                    <StatusChip status={i.task!.status} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-ink-2">Không có gì đang chờ bạn.</p>}
        </section>

        <section className={cn(CARD, "min-w-0 p-5")}>
          <h2 className={cn(H2, "mb-2")}>Hoạt động gần đây</h2>
          <ol className="flex flex-col">
            {project.feed.slice(0, 12).map((f) => (
              <li key={f.id} className="grid grid-cols-[10px_78px_minmax(0,1fr)] items-baseline gap-2.5 py-1.5 text-[13px] leading-snug">
                <span aria-hidden className="size-2 rounded-full" style={{ background: TONE[f.tone].lamp }} />
                <span className="font-mono text-[12px] text-ink-2">{clock(f.ts)}</span><span className="break-words"><span className="font-semibold">{project.tasks.find((t) => t.uid === f.taskId)?.id}</span> {f.text}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

function TaskList({ tasks, onSelect }: { tasks: Task[]; onSelect: (id: string) => void }) {
  return (
    <div className={cn(CARD, "overflow-x-auto")}>
      <Table className="min-w-[820px]">
        <TableHeader><TableRow><TableHead className="pl-4">ID</TableHead><TableHead>Task</TableHead><TableHead>Trạng thái</TableHead><TableHead>CLI làm</TableHead><TableHead>Review</TableHead><TableHead>Tiêu chí</TableHead><TableHead className="pr-4">Lần thử</TableHead></TableRow></TableHeader>
        <TableBody>
          {tasks.map((t) => (
            <TableRow key={t.uid}>
              <TableCell className="pl-4 font-mono text-[12px]">{t.id}</TableCell>
              <TableCell className="whitespace-normal"><button type="button" onClick={() => onSelect(t.id)} className="text-left font-semibold hover:underline">{t.title}</button></TableCell>
              <TableCell><StatusChip status={t.status} /></TableCell>
              <TableCell><span className="flex items-center gap-2"><BotAvatar kind={t.cli} size={26} />{CLI_NAME[t.cli]}</span></TableCell>
              <TableCell>{CLI_NAME[t.reviewer]}</TableCell>
              <TableCell className="tabular-nums">{t.criteria.filter((c) => c.met).length}/{t.criteria.length}</TableCell>
              <TableCell className="pr-4 tabular-nums">{t.attempts}/{t.maxAttempts}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Board({ project, queues }: { project: Project; queues: StatusView["queues"] }) {
  const wide = useMediaQuery("(min-width: 1280px)");
  const [picked, setPicked] = useState<View>("board");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [cli, setCli] = useState(ANY);
  const close = useCallback(() => setSelectedId(null), []);
  const selected = project.tasks.find((t) => t.id === selectedId);
  // Without tasks the other views have nothing to show yet.
  const hasTasks = project.phase !== "planning" && project.tasks.length > 0;
  const view = hasTasks ? picked : "overview";
  const tasks = project.tasks.filter((t) => `${t.id} ${t.title}`.toLowerCase().includes(query.trim().toLowerCase()) && (cli === ANY || CLI_NAME[t.cli] === cli));

  return (
    <div className={cn("grid grid-cols-1", selected && "xl:grid-cols-[minmax(0,1fr)_380px]")}>
      <div className="min-w-0">
        {hasTasks && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b bg-card px-4 py-2.5">
            <Segmented label="Kiểu xem" value={view} onChange={setPicked} className="max-w-full flex-nowrap overflow-x-auto [scrollbar-width:none]"
              items={VIEWS.map(([value, label, Icon]) => ({ value, label: <span className="flex items-center gap-1.5"><Icon aria-hidden className="size-3.5" />{label}</span> }))} />
            {view !== "overview" && view !== "graph" && (
              <div className="flex gap-2 max-sm:w-full">
                <Input aria-label="Tìm task" placeholder="Tìm task" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9 w-[170px] max-sm:flex-1" />
                <div className="w-[150px]"><Pick label="Lọc theo CLI làm" value={cli} options={[ANY, ...CliKind.options.map((c) => CLI_NAME[c])]} onChange={setCli} /></div>
              </div>
            )}
          </div>
        )}
        <main className="flex min-w-0 flex-col gap-5 p-4 sm:p-5">
          <header className="flex items-center gap-3.5">
            <ProjectMark name={project.name} size={44} />
            <div className="min-w-0"><h1 className="display text-[22px] font-semibold">{project.name}</h1>
              <p className="text-[13px] text-ink-2">{project.tasks.length ? `${project.tasks.filter((t) => t.status === "done").length}/${project.tasks.length} task đã merge` : "Chưa có plan"}, Lead là {CLI_NAME[project.leadCli]}</p></div>
            {hasTasks && project.phase === "running" && <Button asChild variant="outline" size="sm" className="ml-auto max-sm:hidden"><Link href={`/projects/${project.id}/plan`}>Xem plan</Link></Button>}
          </header>
          {project.phase === "planning" && <LeadPlanning project={project} />}
          {project.phase === "plan_review" && (
            <div className="soft c-indigo flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
              <p className="min-w-[24ch] flex-1 font-medium">Lead đề xuất {project.tasks.length} task. Đọc tiêu chí nghiệm thu của từng task, rồi duyệt để bắt đầu chạy.</p>
              <Button asChild><Link href={`/projects/${project.id}/plan`}>Xem và giao task</Link></Button>
            </div>
          )}
          {view === "overview" && <Overview project={project} queues={queues} onSelect={setSelectedId} />}
          {view === "board" && <Kanban tasks={tasks} all={project.tasks} selectedId={selectedId} onSelect={setSelectedId} />}
          {view === "list" && <TaskList tasks={tasks} onSelect={setSelectedId} />}
          {view === "timeline" && <Timeline tasks={tasks} onSelect={setSelectedId} />}
          {view === "graph" && <TrackDiagram tasks={project.tasks} selectedId={selectedId} onSelect={setSelectedId} />}
        </main>
      </div>

      {!wide && (
        <Sheet open={!!selected} onClose={close} label={selected ? `${selected.id} ${selected.title}` : "Chi tiết task"}>
          {selected && <TaskPanel key={selected.uid} task={selected} project={project} />}
        </Sheet>
      )}
      {wide && selected && (
        <motion.aside aria-label="Chi tiết task" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2, ease: "easeOut" }}
          className="sticky top-14 h-[calc(100vh-56px)] overflow-y-auto border-l bg-card">
          <Button variant="ghost" size="icon-sm" aria-label="Đóng chi tiết" className="absolute top-4 right-3 z-10" onClick={close}><X aria-hidden /></Button>
          <TaskPanel key={selected.uid} task={selected} project={project} />
        </motion.aside>
      )}
    </div>
  );
}
