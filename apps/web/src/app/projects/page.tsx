"use client";

import { Folder, GitBranch, Plus } from "lucide-react";
import Link from "next/link";
import { BotAvatar } from "@/components/bot";
import { CARD, Chip, Empty, H1, Meter, PAGE, ProjectMark } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace";
import { inbox } from "@/lib/inbox";
import { cn } from "@/lib/utils";
import { clock, leadStopped } from "@/lib/view";

export default function ProjectsPage() {
  const { projects, error } = useWorkspace();
  if (!projects) return <LoadState error={error} />;
  return (
    <main className={PAGE}>
      <header className="flex items-center justify-between gap-3"><h1 className={H1}>Dự án</h1><Button asChild><Link href="/projects/new"><Plus aria-hidden />Dự án mới</Link></Button></header>
      <ul className="flex flex-col gap-3.5">
        {projects.map((p) => {
          const done = p.tasks.filter((t) => t.status === "done").length;
          const waiting = inbox([p]).length;
          const team = [...new Set([p.leadCli, ...p.tasks.flatMap((t) => [t.cli, t.reviewer])])];
          return (
            <li key={p.id}>
              <Link href={`/projects/${p.id}`} className={cn(CARD, "lift flex flex-wrap")}>
                <span className="flex min-w-0 flex-[1_1_420px] gap-4 p-5">
                  <ProjectMark name={p.name} size={56} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="title text-[18px] font-semibold">{p.name}</span>
                    <span className="line-clamp-2 text-ink-2">{p.idea}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[12px] text-ink-2">
                      <span className="flex min-w-0 items-center gap-1.5 font-mono"><Folder aria-hidden className="size-3.5 shrink-0" /><span className="break-all">{p.repoPath}</span></span>
                      <span className="flex items-center gap-1.5 font-mono"><GitBranch aria-hidden className="size-3.5" />{p.baseBranch}</span>
                      {p.github && <Chip>{p.github}</Chip>}
                      {waiting > 0 && <Chip tint="c-amber">{waiting} việc chờ bạn</Chip>}
                    </span>
                  </span>
                </span>
                <span className="flex flex-[0_1_300px] flex-col justify-center gap-3 p-5 max-lg:flex-[1_1_300px] max-lg:pt-0">
                  <span className="flex justify-between text-[13px]"><span className="font-semibold">{p.tasks.length ? `${done}/${p.tasks.length} task đã merge` : leadStopped(p) ? "Lead đã dừng" : "Lead đang lập plan"}</span><span className="text-ink-2">{clock(p.feed[0]?.ts ?? p.createdAt)}</span></span>
                  <Meter value={done} total={p.tasks.length} />
                  <span className="flex -space-x-1.5">{team.map((c) => <span key={c} className="rounded-[10px] border-2 border-card"><BotAvatar kind={c} size={28} /></span>)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {!projects.length && <Empty title="Chưa có dự án nào">Mô tả thứ bạn muốn làm, Lead sẽ chia thành các task để bạn duyệt trước khi agent bắt đầu.</Empty>}
    </main>
  );
}
