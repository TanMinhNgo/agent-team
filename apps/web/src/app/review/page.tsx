"use client";

import Link from "next/link";
import { useState } from "react";
import { Checks, PullRequest, Review, TaskActions } from "@/components/board/task-panel";
import { DiffView } from "@/components/diff-view";
import { CARD, Empty, H1, H2, PAGE, StatusChip } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { Pick } from "@/components/pick";
import { useWorkspace } from "@/components/workspace";
import { cn } from "@/lib/utils";

const ORDER = ["awaiting_approval", "changes_requested", "reviewing", "verifying", "failed", "running", "paused"];
const rank = (status: string) => (ORDER.indexOf(status) + ORDER.length + 1) % (ORDER.length + 1);

export default function ReviewPage() {
  const { projects, error } = useWorkspace();
  const [picked, setPicked] = useState("");
  if (!projects) return <LoadState error={error} />;
  const items = projects.flatMap((project) => project.tasks.filter((t) => t.files.length).map((task) => ({ project, task, label: `${project.name}: ${task.id} ${task.title}` })))
    .sort((a, b) => rank(a.task.status) - rank(b.task.status));
  const current = items.find((i) => i.task.uid === picked) ?? items[0];
  if (!current) return <main className={PAGE}><h1 className={H1}>Review code</h1><Empty bot="agy" state="reviewing" title="Chưa có thay đổi nào">Code của mỗi task hiện ở đây sau khi agent làm xong.</Empty></main>;
  const { project, task } = current;
  return (
    <main className={PAGE}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><h1 className={H1}>Review code</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-ink-2"><StatusChip status={task.status} /><Link className="text-st-blue hover:underline" href={`/projects/${project.id}/tasks/${task.uid}`}>{task.id} {task.title}</Link></p></div>
        <div className="w-full sm:w-[340px]"><Pick label="Task đang review" value={current.label} options={items.map((i) => i.label)} onChange={(v) => setPicked(items.find((i) => i.label === v)?.task.uid ?? "")} /></div>
      </header>
      <DiffView key={task.uid} task={task} />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={cn(CARD, "p-5")}><h2 className={cn(H2, "mb-2.5")}>Nhận xét của reviewer</h2>{task.review ? <Review task={task} /> : <p className="text-ink-2">Chưa review.</p>}</section>
        <section className={cn(CARD, "flex flex-col gap-4 p-5")}><h2 className={H2}>Kiểm chứng trên nhánh này</h2><Checks task={task} /><PullRequest task={task} project={project} /><TaskActions key={task.status} task={task} project={project} /></section>
      </div>
    </main>
  );
}
