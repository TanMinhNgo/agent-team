"use client";

import { CliKind, type RunSummary } from "@agent-team/shared";
import Link from "next/link";
import { useCallback, useState } from "react";
import { EventLog } from "@/components/board/task-panel";
import { BotAvatar } from "@/components/bot";
import { CARD, Chip, Empty, H1, PAGE } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { Pick } from "@/components/pick";
import { Sheet } from "@/components/sheet";
import { Input } from "@/components/ui/input";
import { useRunEvents, useRuns } from "@/lib/api";
import { CLI_NAME } from "@/lib/crew";
import { compact, summarize, tokens, usd } from "@/lib/stats";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { clock, logLines, took } from "@/lib/view";

const KIND = { work: "Làm", review: "Review", verify: "Kiểm chứng", lead: "Lập plan" } as const;
const STATE = { queued: ["Đang chờ", undefined], running: ["Đang chạy", "c-amber"], succeeded: ["Xong", "c-green"], failed: ["Lỗi", "c-red"], paused: ["Hết hạn mức", "c-amber"] } as const;
const ANY = { project: "Mọi dự án", cli: "Mọi CLI", state: "Mọi kết quả" };
const PAGE_SIZE = 60;

const bot = (r: RunSummary) => (r.kind === "verify" ? "verify" as const : r.cli);
const what = (r: RunSummary) => (r.task ? `${r.task.specId} ${r.task.title}` : r.projectName);

function RunDetail({ run }: { run: RunSummary }) {
  const { data, error } = useRunEvents(run.id);
  const facts = [["Bắt đầu", clock(run.startedAt)], ["Thời gian", took(run) || "đang chạy"], ["Lần thử", run.attempt], ["Token", run.usage ? compact(tokens(run)) : "không có"], ...(run.usage?.costUsd != null ? [["Chi phí", usd(run.usage.costUsd)]] : []), ["Mã thoát", run.exitCode ?? "–"]];
  return (
    <aside aria-label="Chi tiết lượt chạy" className={cn("flex min-w-0 flex-col gap-3.5 rounded-2xl bg-card p-4 lg:sticky lg:top-[72px] lg:border lg:max-h-[calc(100vh-88px)]")}>
      <div className="flex items-center gap-3"><BotAvatar kind={bot(run)} size={42} /><div className="min-w-0 flex-1"><p className="font-semibold">{CLI_NAME[bot(run)]}</p><p className="text-[12px] text-ink-2">{KIND[run.kind]}, {run.projectName}</p></div><Chip tint={STATE[run.status][1]}>{STATE[run.status][0]}</Chip></div>
      <p className="text-[15px] font-semibold"><Link className="hover:underline" href={run.task ? `/projects/${run.projectId}/tasks/${run.task.id}` : `/projects/${run.projectId}`}>{what(run)}</Link></p>
      <dl className="grid grid-cols-3 gap-2.5">{facts.map(([k, v]) => <div key={k}><dt className="text-[12px] text-ink-2">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}</dl>
      <div className="min-h-0 overflow-y-auto">{data ? <EventLog events={logLines(data.toReversed(), [{ ...run, kind: "work" }])} /> : <p className="text-ink-2">{error?.message ?? "Đang tải log…"}</p>}</div>
    </aside>
  );
}

export default function RunsPage() {
  const { data, error } = useRuns();
  const [query, setQuery] = useState("");
  const [project, setProject] = useState(ANY.project);
  const [cli, setCli] = useState(ANY.cli);
  const [state, setState] = useState(ANY.state);
  const [picked, setPicked] = useState("");
  const wide = useMediaQuery("(min-width: 1024px)");
  const close = useCallback(() => setPicked(""), []);
  const [limit, setLimit] = useState(PAGE_SIZE);
  if (!data) return <LoadState error={error} />;
  const runs = data.filter((r) => (project === ANY.project || r.projectName === project) && (cli === ANY.cli || CLI_NAME[r.cli] === cli)
    && (state === ANY.state || STATE[r.status][0] === state) && what(r).toLowerCase().includes(query.trim().toLowerCase()));
  const current = runs.find((r) => r.id === picked) ?? runs[0];
  const s = summarize(runs);
  return (
    <main className={PAGE}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className={H1}>Lịch sử chạy</h1><p className="mt-1 text-ink-2">{s.runs} lượt{s.success !== null && `, ${s.success}% thành công`}{s.tokens > 0 && `, ${compact(s.tokens)} token`}</p></div>
        <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:grid-cols-[170px_150px_140px_140px]">
          <Input aria-label="Tìm theo task" placeholder="Tìm theo task" value={query} onChange={(e) => setQuery(e.target.value)} className="h-9" />
          <Pick label="Dự án" value={project} options={[ANY.project, ...new Set(data.map((r) => r.projectName))]} onChange={setProject} />
          <Pick label="CLI" value={cli} options={[ANY.cli, ...CliKind.options.map((c) => CLI_NAME[c])]} onChange={setCli} />
          <Pick label="Kết quả" value={state} options={[ANY.state, ...Object.values(STATE).map(([l]) => l)]} onChange={setState} />
        </div>
      </header>
      {current ? (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]">
          <ul className={cn(CARD, "min-w-0 p-1.5")}>
            {runs.slice(0, limit).map((r) => (
              <li key={r.id}>
                <button type="button" aria-current={r === current && (wide || picked) ? "true" : undefined} onClick={() => setPicked(r.id)} className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left", r === current && (wide || picked) ? "bg-pri-soft" : "hover:bg-fill")}>
                  <span className="w-[78px] shrink-0 font-mono text-[12px] text-ink-2">{clock(r.startedAt)}</span>
                  <BotAvatar kind={bot(r)} size={28} />
                  <span className="min-w-0 flex-1 truncate"><span className="text-ink-2">{KIND[r.kind]}</span> {what(r)}</span>
                  <span className="shrink-0 text-[12px] text-ink-2 tabular-nums max-sm:hidden">{took(r)}</span>
                  <Chip tint={STATE[r.status][1]}>{STATE[r.status][0]}</Chip>
                </button>
              </li>
            ))}
            {runs.length > limit && <li><button type="button" className="w-full rounded-xl py-2.5 text-center font-medium text-st-blue hover:bg-fill" onClick={() => setLimit(limit + PAGE_SIZE)}>Xem thêm {Math.min(PAGE_SIZE, runs.length - limit)} lượt</button></li>}
          </ul>
          {wide ? <RunDetail key={current.id} run={current} /> : (
            <Sheet open={current.id === picked} onClose={close} label={what(current)}><RunDetail key={current.id} run={current} /></Sheet>
          )}
        </div>
      ) : <Empty bot="codex" state="idle" title="Không có lượt chạy nào">{data.length ? "Thử bỏ bớt bộ lọc." : "Lượt chạy hiện ở đây sau khi bạn tạo dự án."}</Empty>}
    </main>
  );
}
