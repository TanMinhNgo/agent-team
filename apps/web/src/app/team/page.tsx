"use client";

import { CliKind } from "@agent-team/shared";
import Link from "next/link";
import { BotAvatar } from "@/components/bot";
import { CARD, Chip, H1, H2, PAGE } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { MemberCard } from "@/components/member-card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useWorkspace } from "@/components/workspace";
import { useRuns, useSettings, useStatus } from "@/lib/api";
import { CLI_NAME, crew } from "@/lib/crew";
import { summarize } from "@/lib/stats";
import { cn } from "@/lib/utils";

export default function TeamPage() {
  const { projects, error } = useWorkspace();
  const { data: status } = useStatus();
  const { data: settings } = useSettings();
  const { data: runs } = useRuns();
  if (!projects) return <LoadState error={error} />;
  const roles = Object.entries(settings?.roles ?? {});
  const doing = (cli: string, key: "cli" | "reviewer") => roles.filter(([, r]) => r[key] === cli).map(([name]) => name).join(", ") || "không có";

  return (
    <main>
      <div className="dotted-ground border-b">
        <div className={PAGE}>
          <header><h1 className={H1}>Đội agent</h1><p className="mt-1 text-ink-2">Bốn CLI trên máy này và bộ kiểm chứng. CLI làm task không bao giờ tự review task đó.</p></header>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-5">
            {crew(projects, status?.queues).map((m) => {
              const s = runs && summarize(runs.filter((r) => r.kind !== "verify" && r.cli === m.kind));
              return (
                <MemberCard key={m.kind} member={m}>
                  {m.kind !== "verify" && (
                    <dl className="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1 border-t pt-2.5 text-[12.5px]">
                      <dt className="text-ink-2">Vai làm</dt><dd>{doing(m.kind, "cli")}</dd>
                      <dt className="text-ink-2">Review cho</dt><dd>{doing(m.kind, "reviewer")}</dd>
                      <dt className="text-ink-2">Đã chạy</dt><dd>{s ? `${s.runs} lượt${s.success === null ? "" : `, ${s.success}% thành công`}` : "–"}</dd>
                    </dl>
                  )}
                </MemberCard>
              );
            })}
          </div>
        </div>
      </div>
      <section className={PAGE}>
        <div className="flex items-center justify-between"><h2 className={H2}>Vai trò</h2><Button asChild variant="outline" size="sm"><Link href="/settings#roles">Sửa vai trò</Link></Button></div>
        <div className={cn(CARD, "overflow-x-auto")}>
          <Table className="min-w-[720px]">
            <TableHeader><TableRow><TableHead className="pl-5">Vai</TableHead><TableHead>CLI làm</TableHead><TableHead>CLI review</TableHead><TableHead className="pr-5">Công cụ được phép</TableHead></TableRow></TableHeader>
            <TableBody>
              {roles.map(([name, r]) => (
                <TableRow key={name}>
                  <TableCell className="pl-5 font-semibold">{name}</TableCell>
                  {[r.cli, r.reviewer].map((cli, i) => <TableCell key={i}><span className="flex items-center gap-2"><BotAvatar kind={CliKind.parse(cli)} size={28} />{CLI_NAME[cli]}</span></TableCell>)}
                  <TableCell className="pr-5 whitespace-normal"><span className="flex flex-wrap gap-1.5">{r.allowedTools.map((t) => <Chip key={t} className="font-mono">{t}</Chip>)}</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </main>
  );
}
