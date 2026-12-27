"use client";

import Link from "next/link";
import { useState } from "react";
import { AskLead } from "@/components/ask-lead";
import { AssignCli } from "@/components/board/assign-cli";
import { Checks, Criteria, PullRequest, TaskActions } from "@/components/board/task-panel";
import { Bot, BotAvatar, type BotState } from "@/components/bot";
import { Chip, Empty, H1 } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace";
import { CLI_NAME } from "@/lib/crew";
import { inbox, KIND_LABEL, type InboxItem } from "@/lib/inbox";
import { cn } from "@/lib/utils";

const MOOD: Record<InboxItem["kind"], BotState> = { approve: "happy", plan: "planning", lead: "alert", paused: "paused", failed: "alert" };
const TINT: Record<InboxItem["kind"], string> = { approve: "c-indigo", plan: "c-amber", lead: "c-red", paused: "c-amber", failed: "c-red" };

function Detail({ item }: { item: InboxItem }) {
  const { task, project, kind } = item;
  const by = task?.cli ?? project.leadCli;
  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <div className="flex items-end gap-3.5">
        <Bot kind={by} state={MOOD[kind]} size={96} />
        <p className={cn("soft mb-3.5 max-w-[500px] rounded-[18px] rounded-bl-[4px] px-4 py-3 text-[15px] leading-normal break-words", `c-${by}`)}>{item.why}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2"><Chip tint={TINT[kind]}>{KIND_LABEL[kind]}</Chip><Chip>{project.name}</Chip><span className="text-[12px] text-ink-2">{task ? `${CLI_NAME[task.cli]} làm, ${CLI_NAME[task.reviewer]} review` : `Lead là ${CLI_NAME[project.leadCli]}`}</span></div>
        <h2 className="display text-[24px] font-semibold">{item.title}</h2>
      </div>
      {task ? (
        <>
          <PullRequest task={task} project={project} />
          <section><h3 className="text-[15px] font-semibold">Tiêu chí nghiệm thu</h3><Criteria task={task} /></section>
          <section><h3 className="text-[15px] font-semibold">Kiểm chứng</h3><Checks task={task} /></section>
          {kind === "paused" && <AssignCli task={task} project={project} />}
          <TaskActions key={task.status} task={task} project={project} />
          <Button asChild variant="ghost" className="self-start"><Link href={item.href}>Xem code và log của {task.id}</Link></Button>
        </>
      ) : kind === "plan" ? <Button asChild className="self-start"><Link href={item.href}>Xem và duyệt plan</Link></Button> : <AskLead projectId={project.id} />}
    </div>
  );
}

export default function ApprovalsPage() {
  const { projects, error } = useWorkspace();
  const [picked, setPicked] = useState("");
  if (!projects) return <LoadState error={error} />;
  const items = inbox(projects);
  const current = items.find((i) => i.key === picked) ?? items[0];
  return (
    <main className="grid min-h-[calc(100vh-56px)] md:grid-cols-[minmax(260px,360px)_minmax(0,1fr)]">
      <aside className="border-b bg-card px-2.5 py-4 md:border-r md:border-b-0">
        <h1 className={cn(H1, "px-2.5 pb-3 sm:text-[24px]")}>Phê duyệt</h1>
        <ul className="flex flex-col gap-0.5">
          {items.map((i) => (
            <li key={i.key}>
              <button type="button" aria-current={i === current ? "true" : undefined} onClick={() => setPicked(i.key)} className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === current ? "bg-pri-soft" : "hover:bg-fill")}>
                <BotAvatar kind={i.task?.cli ?? i.project.leadCli} state={MOOD[i.kind]} size={42} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{i.title}</span><span className="block truncate text-[12px] text-ink-2">{KIND_LABEL[i.kind]}, {i.project.name}</span></span>
                <span aria-hidden className={cn("size-2 rounded-full bg-(--c)", TINT[i.kind])} />
              </button>
            </li>
          ))}
        </ul>
        {!items.length && <Empty title="Không có gì chờ duyệt">Đội agent đang tự làm trong phạm vi bạn đã duyệt.</Empty>}
      </aside>
      <section aria-label="Chi tiết" className="min-w-0 px-4 py-6 sm:px-10 sm:py-8">{current && <Detail key={current.key} item={current} />}</section>
    </main>
  );
}
