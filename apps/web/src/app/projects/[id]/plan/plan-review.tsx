"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { layoutDag } from "@/lib/dag-layout";
import { CLIS, ROLES, type Cli, type Project, type Task, queues } from "@/lib/mock";
import { spring } from "@/lib/motion";
import { checkPlan } from "@/lib/plan-checks";
import { cn } from "@/lib/utils";

function Pick({ label, value, options, onChange, invalid }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; invalid?: boolean }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} aria-invalid={invalid} className="h-9 w-full rounded-lg bg-white"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function PlanReview({ project }: { project: Project }) {
  const [tasks, setTasks] = useState<Task[]>(project.tasks);
  const [selId, setSelId] = useState(tasks[0]!.id);
  const checks = useMemo(() => checkPlan(tasks), [tasks]);
  const blocked = checks.some((c) => !c.ok);
  const approved = project.phase === "running";
  const sel = tasks.find((t) => t.id === selId)!;

  const update = (id: string, patch: Partial<Task>) => setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const setCriteria = (criteria: Task["criteria"]) => update(sel.id, { criteria });

  let waves: { col: number; ids: string[] }[] = [];
  try {
    const { placed } = layoutDag(tasks);
    waves = [...new Set(placed.map((p) => p.col))].map((col) => ({ col, ids: placed.filter((p) => p.col === col).map((p) => p.id) }));
  } catch { /* cycle: reported by the checks above */ }
  const load = (ids: string[]) => {
    const by = new Map<Cli, number>();
    ids.forEach((id) => { const c = tasks.find((t) => t.id === id)!.cli; by.set(c, (by.get(c) ?? 0) + 1); });
    return [...by].map(([cli, n]) => {
      const q = queues.find((x) => x.cli === cli)!;
      return q.paused ? `${cli} chờ quota` : `${cli} ${Math.min(n, q.capacity)}/${q.capacity}${n > q.capacity ? `, ${n - q.capacity} chờ` : ""}`;
    }).join(", ");
  };

  return (
    <main className="flex flex-col gap-6 p-6 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="text-[15px] text-ink-2"><Link className="text-st-blue hover:underline" href={`/projects/${project.id}`}>{project.name}</Link> / Plan lần 1</p>
          <h1 className="display mt-1 font-heading text-[34px] font-bold">Duyệt plan và giao task</h1>
          <p className="mt-1.5 max-w-[64ch] leading-relaxed text-ink-2">{project.lead.split(",")[0]} lập plan, mất 3 phút. Sửa vai, CLI và tiêu chí ngay trong bảng. Khi duyệt, task không phụ thuộc vào ai sẽ vào hàng đợi ngay.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {approved ? (
            <p className="rounded-xl bg-st-green/10 px-4 py-3 text-[15px] font-medium text-st-green-ink">Plan đã duyệt lúc 09:24</p>
          ) : (
            <>
              <Button variant="outline" className="h-11 rounded-xl px-4 text-[15px]">Yêu cầu Lead lập lại</Button>
              <Button disabled={blocked} className="h-11 rounded-xl px-5 text-[15px]" asChild={!blocked}>
                {blocked ? <span>Duyệt plan, giao {tasks.length} task</span> : <Link href={`/projects/${project.id}`}>Duyệt plan, giao {tasks.length} task</Link>}
              </Button>
            </>
          )}
        </div>
      </header>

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
                <TableRow key={t.id} data-state={t.id === selId ? "selected" : undefined}
                  className={cn("transition-colors data-[state=selected]:bg-st-blue/6", bad && "bg-st-red/5")}>
                  <TableCell className="pl-4"><button type="button" onClick={() => setSelId(t.id)} className="font-semibold text-st-blue hover:underline">{t.id}</button></TableCell>
                  <TableCell className="whitespace-normal">
                    {t.title}
                    {bad && <span className="block text-[13px] text-st-red-ink">CLI làm và CLI review đang trùng nhau</span>}
                    {!bad && q?.paused && <span className="block text-[13px] text-st-amber-ink">{t.cli} đang hết quota, sẽ chờ tới 14:00</span>}
                  </TableCell>
                  <TableCell><Pick label={`Vai ${t.id}`} value={t.role} options={ROLES.slice(1)} onChange={(v) => update(t.id, { role: v })} /></TableCell>
                  <TableCell><Pick label={`CLI làm ${t.id}`} value={t.cli} options={CLIS} onChange={(v) => update(t.id, { cli: v as Cli })} /></TableCell>
                  <TableCell><Pick label={`CLI review ${t.id}`} value={t.reviewer} options={CLIS} invalid={bad} onChange={(v) => update(t.id, { reviewer: v as Cli })} /></TableCell>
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
          <motion.section key={sel.id} aria-label="Sửa task" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}
            className="elevated flex flex-[3_1_460px] flex-col gap-4 rounded-2xl bg-card p-5 ring-2 ring-st-blue/40">
            <h2 className="title text-[22px] font-bold"><span className="text-ink-2">{sel.id}</span> {sel.title}</h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pr-goal" className="text-[15px] font-semibold">Mô tả cho agent</Label>
              <Textarea id="pr-goal" rows={3} value={sel.goal} onChange={(e) => update(sel.id, { goal: e.target.value })} className="rounded-xl text-[15px] leading-relaxed" />
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold">Tiêu chí nghiệm thu</span>
              <ul className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                  {sel.criteria.map((c, i) => (
                    <motion.li key={i} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={spring}
                      className="flex items-center gap-2">
                      <span className="w-5 font-semibold text-ink-2">{i + 1}</span>
                      <Input aria-label={`Tiêu chí ${i + 1}`} value={c.text} onChange={(e) => setCriteria(sel.criteria.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className="h-10 flex-1 rounded-xl text-[15px]" />
                      <Button type="button" variant="outline" size="icon" aria-label={`Xoá tiêu chí ${i + 1}`} className="size-10 rounded-xl"
                        onClick={() => setCriteria(sel.criteria.filter((_, j) => j !== i))}>
                        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 3l8 8M11 3l-8 8" /></svg>
                      </Button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              <Button type="button" variant="ghost" className="h-10 self-start rounded-xl border border-dashed border-black/25 px-3 text-ink-2"
                onClick={() => setCriteria([...sel.criteria, { text: "", met: null }])}>Thêm tiêu chí</Button>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
              <div className="flex flex-col gap-1.5"><Label htmlFor="pr-att" className="text-[15px] font-semibold">Số lần thử tối đa</Label>
                <Input id="pr-att" type="number" value={sel.maxAttempts} onChange={(e) => update(sel.id, { maxAttempts: Number(e.target.value) })} className="h-10 rounded-xl" /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="pr-verify" className="text-[15px] font-semibold">Lệnh kiểm chứng</Label>
                <Input id="pr-verify" defaultValue="npm test && npm run build" className="h-10 rounded-xl font-mono text-[13px]" /></div>
            </div>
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
          <section className="rounded-2xl bg-card p-5 ring-1 ring-black/5">
            <h2 className="title mb-2 text-[19px] font-semibold">Ghi chú của Lead</h2>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-snug">{project.leadNotes.map((n) => <li key={n}>{n}</li>)}</ul>
          </section>
        </aside>
      </div>
    </main>
  );
}
