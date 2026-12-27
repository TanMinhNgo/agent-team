import Link from "next/link";
import { Bot } from "@/components/bot";
import { CARD, Chip, Meter } from "@/components/kit";
import type { Member } from "@/lib/crew";
import { cn } from "@/lib/utils";

const JOB = { work: "Đang làm", review: "Đang review", verify: "Đang kiểm chứng", lead: "Đang lập plan cho" } as const;

/** One CLI: its robot, what it is doing, and how full its queue is. */
export function MemberCard({ member, children }: { member: Member; children?: React.ReactNode }) {
  const { kind, name, state, label, jobs, queue } = member;
  return (
    <article className={cn(CARD, "lift flex flex-col overflow-hidden", `c-${kind}`)}>
      <div className="soft flex h-[82px] items-end gap-2.5 px-3.5 pt-3">
        <Bot kind={kind} state={state} size={68} />
        <div className="min-w-0 flex-1 pb-3"><h3 className="text-[15px] font-semibold">{name}</h3><p className="truncate text-[12px]">{kind === "verify" ? "Test, lint, build thật" : kind}</p></div>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 px-3.5 py-3">
        <Chip tint={state === "paused" ? "c-red" : jobs.length ? "c-green" : undefined}><span aria-hidden className={cn("size-[7px] rounded-full bg-current", jobs.length && "lamp-live")} />{label}</Chip>
        <ul className="flex min-h-10 flex-col gap-2">
          {jobs.map((j) => (
            <li key={`${j.project.id}-${j.task?.uid}-${j.kind}`} className="min-w-0">
              <Link href={j.task ? `/projects/${j.project.id}/tasks/${j.task.uid}` : `/projects/${j.project.id}`} className="line-clamp-2 font-semibold hover:underline">{JOB[j.kind]} {j.task ? `${j.task.id} ${j.task.title}` : j.project.name}</Link>
              <p className="truncate text-[12px] text-ink-2">{j.line}</p>
            </li>
          ))}
          {!jobs.length && <li className="text-ink-2">{state === "paused" ? "Task của CLI này được bàn giao cho CLI khác nếu có thể." : "Chưa có việc nào."}</li>}
        </ul>
        {queue && (
          <div className="mt-auto flex flex-col gap-1.5">
            <Meter value={queue.running} total={queue.capacity} />
            <p className="flex justify-between text-[12px] text-ink-2 tabular-nums"><span>{queue.running}/{queue.capacity} chỗ đang dùng</span><span>{queue.waiting} đang chờ</span></p>
          </div>
        )}
        {children}
      </div>
    </article>
  );
}
