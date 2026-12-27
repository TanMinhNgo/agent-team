import type { TaskStatus } from "@agent-team/shared";
import { Bot, type BotKind, type BotState } from "@/components/bot";
import { STATUS, TINT } from "@/lib/status";
import { cn } from "@/lib/utils";

/** Small label on a soft surface; `tint` is one of the c-* colour classes. */
export function Chip({ tint, className, children }: { tint?: string; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex h-[22px] w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-[12px] font-medium [&_svg]:size-3.5", tint ? `soft ${tint}` : "bg-fill text-ink-2", className)}>
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: TaskStatus }) {
  return <Chip tint={TINT[STATUS[status].tone]}><span aria-hidden className="size-[7px] rounded-full bg-(--c)" />{STATUS[status].label}</Chip>;
}

/** Share of a whole; the number beside it carries the exact value. */
export function Meter({ value, total, className }: { value: number; total: number; className?: string }) {
  return (
    <span aria-hidden className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--c,var(--pri))_18%,var(--card))]", className)}>
      <span className="block h-full rounded-full bg-[var(--c,var(--pri))] transition-[width] duration-500" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
    </span>
  );
}

export function Empty({ bot = "claude", state = "happy", title, children }: { bot?: BotKind; state?: BotState; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
      <Bot kind={bot} state={state} size={72} />
      <p className="text-[15px] font-semibold">{title}</p>
      {children && <div className="max-w-[46ch] text-[13px] text-ink-2">{children}</div>}
    </div>
  );
}

/** Square with a project's initial. */
export function ProjectMark({ name, size = 38 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="soft c-indigo grid shrink-0 place-items-center rounded-[30%] font-semibold" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export const PAGE = "mx-auto flex w-full max-w-[1480px] flex-col gap-6 px-4 pt-5 pb-10 sm:px-8 sm:pt-7";
export const CARD = "elevated rounded-2xl bg-card";
export const H1 = "display text-[24px] font-semibold sm:text-[28px]";
export const H2 = "title text-[18px] font-semibold";
