import { CliKind, type RunSummary } from "@agent-team/shared";

export const tokens = (run: RunSummary) => (run.usage ? run.usage.input + run.usage.output : 0);
export const compact = (n: number) => new Intl.NumberFormat("vi-VN", { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const usd = (n: number) => `$${n.toFixed(2)}`;
export const minutes = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} giây` : `${Math.round(ms / 60_000)} phút`);

/** Totals of agent runs. A run stopped by quota is not a failure: another CLI carries the task on. */
export function summarize(runs: RunSummary[]) {
  const ended = runs.filter((r) => r.status === "succeeded" || r.status === "failed");
  const times = ended.flatMap((r) => (r.finishedAt ? [Date.parse(r.finishedAt) - Date.parse(r.startedAt)] : []));
  return {
    runs: runs.length,
    success: ended.length ? Math.round((ended.filter((r) => r.status === "succeeded").length / ended.length) * 100) : null,
    average: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    tokens: runs.reduce((n, r) => n + tokens(r), 0),
    cost: runs.reduce((n, r) => n + (r.usage?.costUsd ?? 0), 0),
    retries: runs.filter((r) => r.kind === "work" && r.attempt > 1).length,
  };
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** One bucket per local calendar day, oldest first, ending today. */
export function byDay(runs: RunSummary[], days: number, value: (run: RunSummary) => number, now = new Date()) {
  const buckets = Array.from({ length: days }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i));
    return { date, byCli: Object.fromEntries(CliKind.options.map((c) => [c, 0])) as Record<CliKind, number>, total: 0 };
  });
  const index = new Map(buckets.map((b) => [dayKey(b.date), b]));
  for (const run of runs) {
    const bucket = index.get(dayKey(new Date(run.startedAt)));
    if (bucket) { bucket.byCli[run.cli] += value(run); bucket.total += value(run); }
  }
  return buckets;
}
