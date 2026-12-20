"use client";

import { motion } from "motion/react";
import { useId, type ReactNode } from "react";
import { snappy } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Item<T extends string> = { value: T; label: ReactNode; badge?: ReactNode };

/** iOS-style segmented control; the white thumb slides between segments with a spring. */
export function Segmented<T extends string>({
  items, value, onChange, label, className, mono,
}: { items: Item<T>[]; value: T; onChange: (v: T) => void; label: string; className?: string; mono?: boolean }) {
  const id = useId();
  return (
    <div role="tablist" aria-label={label} className={cn("inline-flex w-fit flex-wrap gap-0.5 rounded-[10px] bg-secondary p-0.5", className)}>
      {items.map((it) => {
        const on = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(it.value)}
            className={cn(
              "relative min-h-8 whitespace-nowrap rounded-[8px] px-3 text-[14px] transition-colors active:scale-[0.97] motion-reduce:active:scale-100",
              on ? "font-semibold text-ink" : "text-ink-2 hover:text-ink",
              mono && "font-mono text-[12.5px]",
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                transition={snappy}
                className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_3px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.04)]"
              />
            )}
            <span className="relative">
              {it.label}
              {it.badge && <span className="ml-1 text-[12.5px] font-normal text-ink-2">{it.badge}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
