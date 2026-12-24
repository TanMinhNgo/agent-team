import type { TaskStatus } from "@agent-team/shared";
import { STATUS, TONE } from "@/lib/status";
import { cn } from "@/lib/utils";

export function Lamp({ status, className }: { status: TaskStatus; className?: string }) {
  const m = STATUS[status];
  const c = TONE[m.tone].lamp;
  return (
    <span
      aria-hidden
      className={cn("inline-block size-3 shrink-0 rounded-full border-2", m.live && "lamp-live", className)}
      style={{ borderColor: c, background: m.hollow ? "transparent" : c }}
    />
  );
}

export function StatusLabel({ status, className }: { status: TaskStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[15px] font-semibold", className)}>
      <Lamp status={status} /> {STATUS[status].label}
    </span>
  );
}
