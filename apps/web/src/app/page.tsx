"use client";

import { ArrowRight, Bot as BotIcon, FileDiff, FolderPlus, History, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, BotAvatar } from "@/components/bot";
import { CARD, Chip, Empty, H2, Meter, PAGE, ProjectMark } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { MemberCard } from "@/components/member-card";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace";
import { useRuns, useStatus } from "@/lib/api";
import { crew } from "@/lib/crew";
import { ideaDraft } from "@/lib/idea-draft";
import { inbox, KIND_LABEL } from "@/lib/inbox";
import { TINT } from "@/lib/status";
import { byDay, compact, tokens } from "@/lib/stats";
import { clock, type Project } from "@/lib/view";
import { cn } from "@/lib/utils";

const QUICK = [
  ["Dự án mới", "/projects/new", FolderPlus, "c-indigo"], ["Xem đội agent", "/team", BotIcon, "c-codex"], ["Việc chờ duyệt", "/approvals", ShieldCheck, "c-amber"],
  ["Review thay đổi", "/review", FileDiff, "c-agy"], ["Lịch sử chạy", "/runs", History, "c-cursor"],
] as const;
const LIFT = [0, -7, -3, -5, 3];

export default function Home() {
  const { projects, error } = useWorkspace();
  if (!projects) return <LoadState error={error} />;
  return <Dashboard projects={projects} />;
}

function Dashboard({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const { data: status } = useStatus();
  const { data: runs } = useRuns();
  const members = crew(projects, status?.queues);
  const waiting = inbox(projects);
  const tasks = projects.flatMap((p) => p.tasks);
  const feed = projects.flatMap((p) => p.feed.map((f) => ({ ...f, project: p, task: p.tasks.find((t) => t.uid === f.taskId) }))).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 7);
  const hour = new Date().getHours();
  const hello = hour < 11 ? "Chào buổi sáng" : hour < 14 ? "Chào buổi trưa" : hour < 18 ? "Chào buổi chiều" : "Chào buổi tối";
  const today = (value: Parameters<typeof byDay>[2]) => (runs ? compact(byDay(runs, 1, value)[0]!.total) : "–");
  const stats = [
    ["CLI đang làm", `${members.filter((m) => m.kind !== "verify" && m.jobs.length).length}/4`, "ngay lúc này"],
    ["Task đang chạy", tasks.filter((t) => ["running", "verifying", "reviewing"].includes(t.status)).length, "song song"],
    ["Đã merge", `${tasks.filter((t) => t.status === "done").length}/${tasks.length}`, "mọi dự án"],
    ["Chờ bạn", waiting.length, "cần xử lý"],
    ["Lượt chạy", today(() => 1), "hôm nay"],
    ["Token", today(tokens), "hôm nay, không tính cache"],
  ];
  const plan = (form: FormData) => { ideaDraft.text = String(form.get("idea") ?? "").trim(); router.push("/projects/new"); };

  return (
    <main className={PAGE}>
      <section>
        <div className="flex flex-col justify-between gap-x-6 md:flex-row md:items-end">
          <div className="pb-5">
            <h1 className="display text-[26px] font-semibold sm:text-[32px]">{hello} 👋</h1>
            <p className="mt-1.5 text-[16px] text-ink-2">Đội agent của bạn đã sẵn sàng.</p>
          </div>
          <Link href="/team" aria-label="Xem đội agent" className="-mb-[15px] flex items-end justify-center pr-5 max-md:hidden">
            {members.map((m, i) => <span key={m.kind} className="-ml-2" style={{ transform: `translateY(${LIFT[i]}px)` }}><Bot kind={m.kind} state={m.state} size={i === 2 ? 94 : 82} /></span>)}
          </Link>
        </div>
        <form action={plan} className="relative z-10 rounded-[20px] border bg-card p-2 shadow-(--shadow-2)">
          <label htmlFor="idea" className="sr-only">Mô tả thứ bạn muốn làm</label>
          <textarea id="idea" name="idea" rows={3} required maxLength={20000} placeholder="Làm trang bán sách nhỏ: xem danh mục, lọc theo thể loại, thêm vào giỏ và thanh toán giả lập."
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit(); }}
            className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-[16px] leading-normal outline-none placeholder:text-ink-2" />
          <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 pb-0.5">
            <Chip tint="c-indigo" className="h-7">Lead lập plan trước, bạn duyệt rồi mới chạy</Chip>
            <Button type="submit">Lập kế hoạch<ArrowRight aria-hidden /></Button>
          </div>
        </form>
        <div className="flex flex-wrap gap-2 px-1 pt-3.5">
          {QUICK.map(([label, href, Icon, tint]) => <Link key={href} href={href} className={cn("soft inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13.5px] font-medium transition-transform active:scale-[0.97]", tint)}><Icon aria-hidden className="size-4" />{label}</Link>)}
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className={cn(CARD, "min-w-0 px-5 py-4")}>
          <div className="flex items-center justify-between"><h2 className={H2}>Cần bạn quyết định</h2>{waiting.length > 0 && <Button asChild variant="ghost" size="sm"><Link href="/approvals">Tất cả {waiting.length} việc</Link></Button>}</div>
          <ul className="mt-1.5">
            {waiting.slice(0, 5).map((w) => (
              <li key={w.key} className="flex items-center gap-3 border-t py-2.5">
                <BotAvatar kind={w.task?.cli ?? w.project.leadCli} state={w.kind === "failed" ? "alert" : w.kind === "paused" ? "paused" : "idle"} size={40} />
                <div className="min-w-0 flex-1"><p className="truncate font-semibold">{w.title}</p><p className="truncate text-[13px] text-ink-2">{w.project.name}</p></div>
                <Chip tint={w.kind === "failed" ? "c-red" : w.kind === "approve" ? "c-indigo" : "c-amber"} className="max-sm:hidden">{KIND_LABEL[w.kind]}</Chip>
                <Button asChild variant="outline" size="sm"><Link href={w.href}>Xem</Link></Button>
              </li>
            ))}
          </ul>
          {!waiting.length && <Empty title="Không có gì đang chờ bạn">Đội agent tự làm tiếp được.</Empty>}
        </div>
        <div className={cn(CARD, "min-w-0 px-5 py-4")}>
          <h2 className={H2}>Hoạt động gần đây</h2>
          <ul className="mt-1.5">
            {feed.map((f) => (
              <li key={f.id} className="flex items-center gap-2.5 py-[7px]">
                <BotAvatar kind={f.task?.cli ?? f.project.leadCli} size={28} />
                <span className="min-w-0 flex-1 truncate" title={f.text}>{f.text}</span>
                {f.task && <Chip tint={TINT[f.tone]} className="max-sm:hidden">{f.task.id}</Chip>}
                <span className="shrink-0 text-right text-[12px] text-ink-2 tabular-nums">{clock(f.ts)}</span>
              </li>
            ))}
          </ul>
          {feed.length ? <Button asChild variant="outline" size="sm" className="mt-1.5"><Link href="/runs">Mở lịch sử chạy</Link></Button> : <Empty bot="agy" state="idle" title="Chưa có hoạt động nào">Tạo dự án đầu tiên để đội bắt đầu.</Empty>}
        </div>
      </section>

      <section>
        <div className="mb-3.5 flex items-center justify-between"><h2 className={H2}>Đội agent</h2><Button asChild variant="outline" size="sm"><Link href="/team">Mở trang đội</Link></Button></div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(230px,100%),1fr))] gap-4">{members.map((m) => <MemberCard key={m.kind} member={m} />)}</div>
      </section>

      <section className="grid items-start gap-5 lg:grid-cols-2">
        <div className={cn(CARD, "min-w-0 overflow-hidden")}>
          <div className="flex items-center justify-between px-5 pt-4 pb-2.5"><h2 className={H2}>Dự án</h2><Button asChild variant="ghost" size="sm"><Link href="/projects">Tất cả dự án</Link></Button></div>
          {projects.slice(0, 5).map((p) => {
            const done = p.tasks.filter((t) => t.status === "done").length;
            return (
              <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center gap-3.5 border-t px-5 py-3 hover:bg-fill">
                <ProjectMark name={p.name} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="block truncate font-mono text-[12px] text-ink-2">{p.github ?? p.baseBranch}</span></span>
                <span className="w-[120px] shrink-0 text-[12px]">{p.tasks.length ? `${done}/${p.tasks.length} đã merge` : "Chưa có plan"}<Meter value={done} total={p.tasks.length} className="mt-1.5" /></span>
              </Link>
            );
          })}
          {!projects.length && <Empty bot="cursor" title="Chưa có dự án nào"><Link className="text-st-blue hover:underline" href="/projects/new">Tạo dự án đầu tiên</Link></Empty>}
        </div>
        <div className={cn(CARD, "px-5 pt-4 pb-5")}>
          <div className="mb-3 flex items-center justify-between"><h2 className={H2}>Tình hình</h2><Button asChild variant="ghost" size="sm"><Link href="/analytics">Thống kê</Link></Button></div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
            {stats.map(([name, value, note]) => <div key={name}><dt className="text-[12px] text-ink-2">{name}</dt><dd className="text-[21px] leading-tight font-semibold tracking-tight">{value}</dd><dd className="text-[12px] text-ink-2">{note}</dd></div>)}
          </dl>
        </div>
      </section>
    </main>
  );
}
