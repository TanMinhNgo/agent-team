"use client";

import { CliKind, type RunSummary } from "@agent-team/shared";
import { useState } from "react";
import { BotAvatar } from "@/components/bot";
import { CARD, H1, H2, Meter, PAGE } from "@/components/kit";
import { LoadState } from "@/components/load-state";
import { Pick } from "@/components/pick";
import { Segmented } from "@/components/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useRuns } from "@/lib/api";
import { CLI_NAME } from "@/lib/crew";
import { byDay, compact, minutes, summarize, tokens, usd } from "@/lib/stats";
import { cn } from "@/lib/utils";

const ALL = "Mọi dự án";
const METRICS = { tokens: ["Token", tokens], runs: ["Lượt chạy", () => 1] } as const;

/** Stacked columns, one per day. The table below the charts holds the same totals as text. */
function DayChart({ runs, days }: { runs: RunSummary[]; days: number }) {
  const [metric, setMetric] = useState<keyof typeof METRICS>("tokens");
  const [over, setOver] = useState<number>();
  const buckets = byDay(runs, days, METRICS[metric][1]);
  const top = Math.max(1, ...buckets.map((b) => b.total));
  const step = 10 ** Math.floor(Math.log10(top));
  const max = Math.ceil(top / step) * step;
  const day = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
  const tip = over === undefined ? undefined : buckets[over];
  return (
    <section className={cn(CARD, "min-w-0 px-5 py-4 lg:col-span-2")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={H2}>{METRICS[metric][0]} mỗi ngày</h2>
        <Segmented label="Số liệu" value={metric} onChange={setMetric} items={[{ value: "tokens", label: "Token" }, { value: "runs", label: "Lượt chạy" }]} />
      </div>
      <ul aria-label="Chú giải" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">{CliKind.options.map((c) => <li key={c} className={cn("flex items-center gap-1.5", `c-${c}`)}><span aria-hidden className="size-[9px] rounded-[3px] bg-(--c)" />{CLI_NAME[c]}</li>)}</ul>
      <div className="mt-3 grid grid-cols-[44px_minmax(0,1fr)] gap-x-2" onPointerLeave={() => setOver(undefined)}>
        <div className="flex h-[190px] flex-col justify-between text-right text-[11px] text-ink-2 tabular-nums"><span>{compact(max)}</span><span>{metric === "runs" && max < 2 ? "" : compact(max / 2)}</span><span>0</span></div>
        <div className="relative">
          <div aria-hidden className="absolute inset-0 flex flex-col justify-between">{[0, 1, 2].map((i) => <span key={i} className="border-t" />)}</div>
          <div className="relative flex h-[190px] gap-0.5">
            {buckets.map((b, i) => (
              <button key={b.date.getTime()} type="button" onPointerEnter={() => setOver(i)} onFocus={() => setOver(i)} onBlur={() => setOver(undefined)}
                aria-label={`${day(b.date)}: ${compact(b.total)}. ${CliKind.options.filter((c) => b.byCli[c]).map((c) => `${CLI_NAME[c]} ${compact(b.byCli[c])}`).join(", ")}`}
                className={cn("flex h-full min-w-0 flex-1 cursor-default flex-col-reverse items-center gap-0.5 transition-opacity", over !== undefined && over !== i && "opacity-45")}>
                {CliKind.options.filter((c) => b.byCli[c]).map((c) => <span key={c} className={cn("w-full max-w-[26px] shrink-0 bg-(--c) last:rounded-t-[4px]", `c-${c}`)} style={{ height: `max(2px, calc(${(b.byCli[c] / max) * 100}% - 2px))` }} />)}
              </button>
            ))}
          </div>
          {tip && over !== undefined && (
            <div role="status" className="pointer-events-none absolute top-0 z-10 rounded-[9px] bg-[#1b2340] px-3 py-2 text-[12px] whitespace-nowrap text-white" style={over < days / 2 ? { left: `${((over + 1) / days) * 100}%` } : { right: `${((days - over) / days) * 100}%` }}>
              <p className="font-semibold">{day(tip.date)}: {compact(tip.total)}</p>
              {CliKind.options.filter((c) => tip.byCli[c]).map((c) => <p key={c} className={cn("flex items-center gap-1.5", `c-${c}`)}><span aria-hidden className="size-2 rounded-[2px] bg-(--c)" /><span className="flex-1 pr-3">{CLI_NAME[c]}</span>{compact(tip.byCli[c])}</p>)}
            </div>
          )}
        </div>
        <span />
        <div className="mt-1.5 flex justify-between text-[11px] text-ink-2 tabular-nums">{[0, Math.floor((days - 1) / 2), days - 1].map((i) => <span key={i}>{day(buckets[i]!.date)}</span>)}</div>
      </div>
    </section>
  );
}

export default function AnalyticsPage() {
  const { data, error } = useRuns();
  return data ? <Dashboard data={data} /> : <LoadState error={error} />;
}

function Dashboard({ data }: { data: RunSummary[] }) {
  const [days, setDays] = useState<"7" | "14" | "30">("14");
  const [project, setProject] = useState(ALL);
  // Fixed when the page opens, so the window does not slide while it is read.
  const [now] = useState(() => Date.now());
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (Number(days) - 1));
  // The verifier runs commands, not an agent, so its runs would distort every figure here.
  const runs = data.filter((r) => r.kind !== "verify" && (project === ALL || r.projectName === project) && Date.parse(r.startedAt) >= since.getTime());
  const s = summarize(runs);
  const rows = CliKind.options.map((cli) => ({ cli, ...summarize(runs.filter((r) => r.cli === cli)) }));
  const kpi = [
    ["Lượt chạy", s.runs, "làm, review và lập plan"], ["Thành công", s.success === null ? "–" : `${s.success}%`, "không tính lượt hết hạn mức"], ["Thời gian trung bình", s.average === null ? "–" : minutes(s.average), "mỗi lượt"],
    ["Token", compact(s.tokens), "CLI tự báo, không tính cache"], ["Chi phí", usd(s.cost), "chỉ Claude Code báo chi phí"], ["Làm lại", s.retries, "lượt làm từ lần thứ 2"],
  ];
  return (
    <main className={PAGE}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={H1}>Thống kê</h1>
        <div className="flex flex-wrap gap-2"><Segmented label="Khoảng thời gian" value={days} onChange={setDays} items={(["7", "14", "30"] as const).map((d) => ({ value: d, label: `${d} ngày` }))} />
          <div className="w-[180px]"><Pick label="Dự án" value={project} options={[ALL, ...new Set(data.map((r) => r.projectName))]} onChange={setProject} /></div></div>
      </header>
      <dl className={cn(CARD, "grid grid-cols-2 gap-x-4 gap-y-5 px-6 py-5 sm:grid-cols-3 xl:grid-cols-6")}>
        {kpi.map(([name, value, note]) => <div key={name}><dt className="text-[12px] text-ink-2">{name}</dt><dd className="text-[25px] leading-tight font-semibold tracking-tight">{value}</dd><dd className="text-[12px] text-ink-2">{note}</dd></div>)}
      </dl>
      <div className="grid gap-5 lg:grid-cols-3">
        <DayChart runs={runs} days={Number(days)} />
        <section className={cn(CARD, "flex flex-col gap-4 px-5 py-4")}>
          <h2 className={H2}>Lượt chạy theo CLI</h2>
          {rows.map((r) => (
            <div key={r.cli} className={`c-${r.cli}`}><p className="mb-1.5 flex justify-between text-[13px]"><span className="font-semibold">{CLI_NAME[r.cli]}</span><span className="text-ink-2 tabular-nums">{r.runs} lượt</span></p><Meter value={r.runs} total={s.runs} className="h-2" /></div>
          ))}
        </section>
      </div>
      <section className={cn(CARD, "overflow-x-auto")}>
        <h2 className={cn(H2, "px-5 pt-4 pb-2")}>Từng CLI đang làm thế nào</h2>
        <Table className="min-w-[760px]">
          <TableHeader><TableRow><TableHead className="pl-5">CLI</TableHead><TableHead>Lượt chạy</TableHead><TableHead>Thành công</TableHead><TableHead>Thời gian trung bình</TableHead><TableHead>Token</TableHead><TableHead>Chi phí</TableHead><TableHead className="pr-5">Làm lại</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.cli} className="tabular-nums">
                <TableCell className="pl-5"><span className="flex items-center gap-2.5 font-semibold"><BotAvatar kind={r.cli} size={32} />{CLI_NAME[r.cli]}</span></TableCell>
                <TableCell>{r.runs}</TableCell><TableCell>{r.success === null ? "–" : `${r.success}%`}</TableCell><TableCell>{r.average === null ? "–" : minutes(r.average)}</TableCell>
                <TableCell>{compact(r.tokens)}</TableCell><TableCell>{r.cost ? usd(r.cost) : "không báo"}</TableCell><TableCell className="pr-5">{r.retries}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </main>
  );
}
