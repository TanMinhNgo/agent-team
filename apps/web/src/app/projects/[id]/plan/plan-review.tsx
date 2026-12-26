"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CliKind, type EditPlanTaskRequest, type StatusView } from "@agent-team/shared";
import { useState } from "react";
import { AskLead } from "@/components/ask-lead";
import { ActionError, LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { layoutDag } from "@/lib/dag-layout";
import { api, useAction, useProject, useSettings, useStatus } from "@/lib/api";
import { spring } from "@/lib/motion";
import { checkPlan } from "@/lib/plan-checks";
import { cn } from "@/lib/utils";
import { toProject, type Project, type Task } from "@/lib/view";

function Pick({ label, value, options, onChange, invalid, disabled }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; invalid?: boolean; disabled?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} aria-invalid={invalid} className="h-9 w-full rounded-lg bg-white"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
    </Select>
  );
}

type Draft = Pick<Task, "role" | "goal" | "cli" | "reviewer" | "maxAttempts"> & { criteria: string[] };
type Row = Omit<Task, "criteria"> & { criteria: string[] };

function toRequest({ criteria, ...rest }: Partial<Draft>): EditPlanTaskRequest {
  return { ...rest, ...(criteria && { acceptanceCriteria: criteria.map((c) => c.trim()).filter(Boolean) }) };
}

export function PlanPage({ id }: { id: string }) {
  const { data, error } = useProject(id);
  const { data: status } = useStatus();
  const { data: settings } = useSettings();
  if (!data) return <LoadState error={error} />;
  const project = toProject(data);
  if (project.phase === "planning" || !project.tasks.length) {
    return <p className="p-6 leading-relaxed text-ink-2 lg:p-8">Chưa có plan để duyệt. <Link className="text-st-blue hover:underline" href={`/projects/${id}`}>Về bảng điều phối</Link></p>;
  }
  const roles = Object.keys(settings?.roles ?? {}).filter((r) => r !== "lead");
  return <PlanReview project={project} queues={status?.queues ?? []} roles={roles} />;
}

function PlanReview({ project, queues, roles }: { project: Project; queues: StatusView["queues"]; roles: string[] }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  // Unsaved edits lie on top of the server's plan, so a live refresh never wipes what is being typed.
  const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({});
  const tasks: Row[] = project.tasks.map((t) => ({ ...t, criteria: t.criteria.map((c) => c.text), ...drafts[t.uid] }));
  const [selId, setSelId] = useState(tasks[0]!.uid);
  const checks = checkPlan(tasks);
  const blocked = checks.some((c) => !c.ok);
  const dirty = Object.keys(drafts).length;
  const approved = project.phase === "running";
  const sel = tasks.find((t) => t.uid === selId) ?? tasks[0]!;

  const update = (uid: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [uid]: { ...d[uid], ...patch } }));
  const setCriteria = (criteria: string[]) => update(sel.uid, { criteria });
  const save = async () => {
    for (const [uid, draft] of Object.entries(drafts)) {
      await api.editTask(project.id, uid, toRequest(draft));
      setDrafts((d) => { const rest = { ...d }; delete rest[uid]; return rest; });
    }
  };
  const approve = async () => {
    if (await run(async () => { await save(); await api.approvePlan(project.id); })) router.push(`/projects/${project.id}`);
  };

  let waves: { col: number; ids: string[] }[] = [];
  try {
    const { placed } = layoutDag(tasks);
    waves = [...new Set(placed.map((p) => p.col))].sort((a, b) => a - b).map((col) => ({ col, ids: placed.filter((p) => p.col === col).map((p) => p.id) }));
  } catch { /* cycle: reported by the checks above */ }
  const load = (ids: string[]) => {
    const by = new Map<CliKind, number>();
    ids.forEach((id) => { const c = tasks.find((t) => t.id === id)!.cli; by.set(c, (by.get(c) ?? 0) + 1); });
    return [...by].map(([cli, n]) => {
      const q = queues.find((x) => x.cli === cli);
      if (!q) return `${cli} ${n}`;
      return q.paused ? `${cli} đang tạm dừng` : `${cli} ${Math.min(n, q.capacity)}/${q.capacity}${n > q.capacity ? `, ${n - q.capacity} chờ` : ""}`;
    }).join(", ");
  };

  return (
    <main className="flex flex-col gap-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="text-[15px] text-ink-2"><Link className="text-st-blue hover:underline" href={`/projects/${project.id}`}>{project.name}</Link> / Plan</p>
          <h1 className="display mt-1 font-heading text-[34px] font-bold">Duyệt plan và giao task</h1>
          <p className="mt-1.5 max-w-[64ch] leading-relaxed text-ink-2">{project.leadCli} đã lập plan này. Sửa vai, CLI và tiêu chí ngay trong bảng. Khi duyệt, task không phụ thuộc vào ai sẽ vào hàng đợi ngay.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {approved ? (
            <p className="rounded-xl bg-st-green/10 px-4 py-3 text-[15px] font-medium text-st-green-ink">Plan đã được duyệt</p>
          ) : (
            <>
              <Button variant="outline" className="h-11 rounded-xl px-4 text-[15px]" disabled={busy || asking} onClick={() => setAsking(true)}>Yêu cầu Lead lập lại</Button>
              {dirty > 0 && <Button variant="outline" className="h-11 rounded-xl px-4 text-[15px]" disabled={busy || blocked} onClick={() => run(save)}>Lưu {dirty} task đã sửa</Button>}
              <Button className="h-11 rounded-xl px-5 text-[15px]" disabled={busy || blocked} onClick={approve}>{busy ? "Đang gửi…" : `Duyệt plan, giao ${tasks.length} task`}</Button>
            </>
          )}
        </div>
      </header>
      <ActionError message={error} />
      {asking && (
        <div className="max-w-[70ch] rounded-2xl bg-card p-5 ring-1 ring-black/5">
          <AskLead projectId={project.id} onSent={() => router.push(`/projects/${project.id}`)} onCancel={() => setAsking(false)} />
        </div>
      )}

      <section aria-label="Kiểm tra plan" aria-live="polite" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
        {checks.map((c) => (
          <motion.div key={c.title} layout transition={spring}
            className={cn("rounded-xl bg-card px-4 py-3 ring-1 transition-colors", c.ok ? "ring-black/5" : "bg-st-red/5 ring-st-red")}>
            <p className="flex gap-2 font-semibold">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={String(c.ok)} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ type: "spring", bounce: 0.35, duration: 0.35 }} className={c.ok ? "text-st-green-ink" : "text-st-red-ink"}>
                  {c.ok ? "✓" : "✗"}
                </motion.span>
              </AnimatePresence>
              {c.title}
            </p>
            <p className="mt-0.5 text-[14px] leading-snug text-ink-2">{c.detail}</p>
          </motion.div>
        ))}
      </section>

      <div className="elevated overflow-x-auto rounded-2xl bg-card">
        <Table className="min-w-[860px]">
          <TableHeader>
            <TableRow className="bg-fill hover:bg-fill">
              <TableHead className="w-[7%] pl-4">ID</TableHead>
              <TableHead className="w-[25%]">Task</TableHead>
              <TableHead className="w-[13%]">Vai</TableHead>
              <TableHead className="w-[13%]">CLI làm</TableHead>
              <TableHead className="w-[13%]">CLI review</TableHead>
              <TableHead className="w-[11%]">Phụ thuộc</TableHead>
              <TableHead className="w-[8%]">Tiêu chí</TableHead>
              <TableHead className="w-[10%] pr-4">Đợt chạy</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((t) => {
              const bad = t.cli === t.reviewer;
              const q = queues.find((x) => x.cli === t.cli);
              return (
                <TableRow key={t.uid} data-state={t.uid === sel.uid ? "selected" : undefined}
                  className={cn("transition-colors data-[state=selected]:bg-st-blue/6", bad && "bg-st-red/5")}>
                  <TableCell className="pl-4"><button type="button" onClick={() => setSelId(t.uid)} className="font-semibold text-st-blue hover:underline">{t.id}</button></TableCell>
                  <TableCell className="whitespace-normal">
                    {t.title}
                    {bad && <span className="block text-[13px] text-st-red-ink">CLI làm và CLI review đang trùng nhau</span>}
                    {!bad && !!q?.paused && <span className="block text-[13px] text-st-amber-ink">{t.cli} đang tạm dừng, task sẽ phải chờ</span>}
                  </TableCell>
                  <TableCell><Pick label={`Vai ${t.id}`} value={t.role} options={roles.includes(t.role) ? roles : [t.role, ...roles]} disabled={approved} onChange={(v) => update(t.uid, { role: v })} /></TableCell>
                  <TableCell><Pick label={`CLI làm ${t.id}`} value={t.cli} options={CliKind.options} disabled={approved} onChange={(v) => update(t.uid, { cli: CliKind.parse(v) })} /></TableCell>
                  <TableCell><Pick label={`CLI review ${t.id}`} value={t.reviewer} options={CliKind.options} disabled={approved} invalid={bad} onChange={(v) => update(t.uid, { reviewer: CliKind.parse(v) })} /></TableCell>
                  <TableCell className="text-ink-2">{t.dependsOn.join(", ") || "Không"}</TableCell>
                  <TableCell>{t.criteria.length}</TableCell>
                  <TableCell className="pr-4">Đợt {(waves.find((w) => w.ids.includes(t.id))?.col ?? 0) + 1}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <AnimatePresence mode="wait" initial={false}>
          <motion.section key={sel.uid} aria-label="Sửa task" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}
            className="elevated min-w-0 flex-[3_1_300px] rounded-2xl bg-card p-5 ring-2 ring-st-blue/40">
            <fieldset disabled={approved} className="flex min-w-0 flex-col gap-4">
            <h2 className="title text-[22px] font-bold"><span className="text-ink-2">{sel.id}</span> {sel.title}</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pr-goal" className="text-[15px] font-semibold">Mô tả cho agent</Label>
              <Textarea id="pr-goal" rows={3} value={sel.goal} onChange={(e) => update(sel.uid, { goal: e.target.value })} className="rounded-xl text-[15px] leading-relaxed" />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold">Tiêu chí nghiệm thu</span>
              <ul className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                  {sel.criteria.map((c, i) => (
                    <motion.li key={i} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring}
                      className="flex items-center gap-2">
                      <span className="w-5 font-semibold text-ink-2">{i + 1}</span>
                      <Input aria-label={`Tiêu chí ${i + 1}`} value={c} onChange={(e) => setCriteria(sel.criteria.map((x, j) => (j === i ? e.target.value : x)))} className="h-10 flex-1 rounded-xl text-[15px]" />
                      <Button type="button" variant="outline" size="icon" aria-label={`Xoá tiêu chí ${i + 1}`} className="size-10 rounded-xl"
                        onClick={() => setCriteria(sel.criteria.filter((_, j) => j !== i))}>
                        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 3l8 8M11 3l-8 8" /></svg>
                      </Button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              <Button type="button" variant="ghost" className="h-10 self-start rounded-xl border border-dashed border-black/25 px-3 text-ink-2"
                onClick={() => setCriteria([...sel.criteria, ""])}>Thêm tiêu chí</Button>
            </div>
            <div className="flex max-w-[200px] flex-col gap-1.5"><Label htmlFor="pr-att" className="text-[15px] font-semibold">Số lần thử tối đa</Label>
              <Input id="pr-att" type="number" min={1} max={100} value={sel.maxAttempts} onChange={(e) => update(sel.uid, { maxAttempts: Math.max(1, Math.trunc(Number(e.target.value)) || 1) })} className="h-10 rounded-xl" /></div>
            </fieldset>
          </motion.section>
        </AnimatePresence>

        <aside className="flex flex-[2_1_300px] flex-col gap-4">
          <section className="elevated rounded-2xl bg-card p-5">
            <h2 className="title mb-2.5 text-[19px] font-semibold">Thứ tự chạy dự kiến</h2>
            <ol className="flex flex-col gap-2">
              {waves.map((w) => (
                <li key={w.col} className="grid grid-cols-[64px_1fr] gap-2 text-[15px]">
                  <span className="font-semibold">Đợt {w.col + 1}</span>
                  <span>{w.ids.join(", ")}<span className="block text-[13px] text-ink-2">{load(w.ids)}</span></span>
                </li>
              ))}
            </ol>
          </section>
          {project.leadNotes.length > 0 && <section className="rounded-2xl bg-card p-5 ring-1 ring-black/5">
            <h2 className="title mb-2 text-[19px] font-semibold">Ghi chú của Lead</h2>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-snug">{project.leadNotes.map((n) => <li key={n}>{n}</li>)}</ul>
          </section>}
        </aside>
      </div>
    </main>
  );
}
