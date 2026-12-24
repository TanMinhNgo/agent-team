"use client";

import { motion } from "motion/react";
import type { TaskStatus } from "@agent-team/shared";
import { spring } from "@/lib/motion";
import { PIPELINE, pipelineIndex } from "@/lib/status";
import { cn } from "@/lib/utils";

/** Pipeline progress; the filled rail grows to the current step. */
export function Trail({ status, times, size = "sm" }: { status: TaskStatus; times?: string[]; size?: "sm" | "lg" }) {
  const at = pipelineIndex(status);
  const pct = (at / (PIPELINE.length - 1)) * 100;
  return (
    <div className="relative" aria-label={`Tiến trình: bước ${at + 1}/${PIPELINE.length}`} role="img">
      <div className="absolute inset-x-[7%] top-[6px] h-[3px] rounded-full bg-black/10" aria-hidden>
        <motion.div className="h-full rounded-full bg-ink" initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={spring} />
      </div>
      <ol className="relative flex">
        {PIPELINE.map((s, i) => (
          <li key={s.status} className="flex flex-1 flex-col items-center gap-1 text-center">
            <span
              className={cn(
                "size-[15px] rounded-full border-2 transition-colors",
                i < at && "border-ink bg-ink",
                i === at && "border-ink bg-white ring-4 ring-black/10",
                i > at && "border-black/25 bg-white",
              )}
            />
            <span className={cn("leading-tight", size === "lg" ? "text-[14px]" : "text-[12px]", i === at ? "font-semibold text-ink" : "text-ink-2")}>{s.label}</span>
            {times && <span className="font-mono text-[12px] text-ink-2">{times[i] || "–"}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
