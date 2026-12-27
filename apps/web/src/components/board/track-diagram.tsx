"use client";

import { motion } from "motion/react";
import { Lamp } from "@/components/lamp";
import { COL_W, NODE_H, NODE_W, layoutDag } from "@/lib/dag-layout";
import type { Task } from "@/lib/view";
import { spring } from "@/lib/motion";
import { STATUS } from "@/lib/status";
import { cn } from "@/lib/utils";

const TOP = 28;

export function TrackDiagram({ tasks, selectedId, onSelect }: { tasks: Task[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const { placed, edges, width, height } = layoutDag(tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const col = new Map(placed.map((p) => [p.id, p.col]));
  const cols = Math.max(...placed.map((p) => p.col)) + 1;

  return (
    <section aria-label="Sơ đồ task" className="elevated dotted-ground overflow-x-auto rounded-2xl p-4">
      <div className="relative" style={{ width, height: height + TOP }}>
        {Array.from({ length: cols }, (_, c) => (
          <span key={c} className="absolute top-0 text-[13px] font-semibold text-ink-2" style={{ left: c * COL_W }}>
            {c === 0 ? "Không phụ thuộc" : `Bậc ${c}`}
          </span>
        ))}

        <svg className="absolute left-0" style={{ top: TOP }} width={width} height={height} aria-hidden>
          {edges.map((e) => {
            const live = byId.get(e.from)?.status === "done";
            return (
              <motion.path
                key={`${e.from}-${e.to}`}
                d={e.path}
                fill="none"
                strokeLinecap="round"
                strokeWidth={live ? 3 : 2}
                stroke={live ? "var(--color-st-green)" : "var(--color-st-off)"}
                strokeDasharray={live ? undefined : "6 6"}
                // One orchestrated moment on load: the tracks are laid column by column.
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.5, ease: "easeOut", delay: 0.15 + (col.get(e.to) ?? 0) * 0.12 }}
              />
            );
          })}
        </svg>

        <ol className="contents">
          {placed.map((p) => {
            const t = byId.get(p.id)!;
            const met = t.criteria.filter((c) => c.met === true).length;
            const gate = t.status === "awaiting_approval";
            const selected = t.id === selectedId;
            return (
              <motion.li
                key={t.id}
                className="absolute"
                style={{ left: p.x, top: p.y + TOP, width: NODE_W, height: NODE_H }}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...spring, delay: p.col * 0.12 }}
              >
                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  aria-pressed={selected}
                  className={cn(
                    "relative flex size-full flex-col justify-between rounded-2xl border bg-card shadow-(--shadow-1) px-3 py-2 text-left transition-[transform,background-color] duration-150 hover:bg-card active:scale-[0.97] motion-reduce:active:scale-100",
                    gate ? "border-st-blue shadow-[0_0_0_3px_var(--card),0_0_0_5px_var(--color-st-blue)]" : "border-ink/10",
                    t.status === "draft" && "border-dashed border-ink/25",
                  )}
                >
                  {/* Selection ring glides from the previous task to this one. */}
                  {selected && (
                    <motion.span layoutId="node-ring" transition={spring} aria-hidden
                      className={cn("pointer-events-none absolute rounded-[16px] ring-[3px] ring-st-blue/50", gate ? "-inset-[9px]" : "-inset-[4px]")} />
                  )}
                  <span className="flex items-start gap-2">
                    <Lamp status={t.status} className="mt-0.5" />
                    <span title={t.title} className="line-clamp-2 min-w-0 text-[13.5px] font-medium leading-tight"><span className="text-ink-2">{t.id}</span> {t.title}</span>
                  </span>
                  <span className="flex justify-between gap-2 text-[12.5px] text-ink-2">
                    <span className="truncate">{t.role}{t.attempts > 1 && ` · lần ${t.attempts}/${t.maxAttempts}`}</span><span className="shrink-0">{met}/{t.criteria.length} tiêu chí</span>
                  </span>
                  <span className="flex justify-between gap-2 text-[13px]">
                    <span className="truncate font-semibold">{STATUS[t.status].label}</span>
                    <span className="shrink-0">{t.cli}</span>
                  </span>
                </button>
              </motion.li>
            );
          })}
        </ol>
      </div>
      <p className="mt-3 text-[13px] text-ink-2">Mỗi cột là một bậc phụ thuộc. Đường liền màu xanh: task phía trước đã merge. Đường đứt: còn chờ.</p>
    </section>
  );
}
