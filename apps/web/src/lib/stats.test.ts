import type { RunSummary } from "@agent-team/shared";
import { describe, expect, it } from "vitest";
import { fileComments, numbered, splitRows, type DiffLine } from "./diff";
import { byDay, summarize } from "./stats";

const run = (over: Partial<RunSummary>) => ({ cli: "claude", kind: "work", status: "succeeded", attempt: 1, startedAt: new Date(2026, 0, 5, 1).toISOString(), finishedAt: new Date(2026, 0, 5, 1, 2).toISOString(), usage: { input: 10, output: 5, costUsd: 0.5 }, ...over }) as RunSummary;

describe("stats", () => {
  it("ignores active and quota-stopped runs in the success rate", () => {
    const s = summarize([run({}), run({ status: "failed", attempt: 2, usage: null }), run({ status: "running", finishedAt: null }), run({ status: "paused" })]);
    expect(s).toMatchObject({ runs: 4, success: 50, average: 120_000, tokens: 45, cost: 1.5, retries: 1 });
    expect(summarize([])).toMatchObject({ success: null, average: null });
  });
  it("buckets by local day and drops older runs", () => {
    const days = byDay([run({}), run({ cli: "codex", startedAt: new Date(2026, 0, 4, 23, 59).toISOString() }), run({ startedAt: new Date(2025, 11, 1).toISOString() })], 2, () => 1, new Date(2026, 0, 5, 12));
    expect(days.map((d) => [d.byCli.claude, d.byCli.codex, d.total])).toEqual([[0, 1, 1], [1, 0, 1]]);
  });
});

describe("diff", () => {
  const line = (kind: DiffLine["kind"], code: string): DiffLine => ({ kind, code });
  it("pairs replaced lines and keeps context on both sides", () => {
    const rows = splitRows([line("@", "@@"), line(" ", "a"), line("-", "b"), line("-", "c"), line("+", "B"), line(" ", "d"), line("+", "e")]);
    expect(rows.map((r) => r.hunk ?? [r.left?.code, r.right?.code])).toEqual(["@@", ["a", "a"], ["b", "B"], ["c", undefined], ["d", "d"], [undefined, "e"]]);
  });
  it("counts line numbers from each hunk header", () => {
    const lines = numbered([line("@", "@ -3,2 +4,3 @@"), line(" ", "x"), line("-", "y"), line("+", "z"), line("+", "w"), line("@", "@ -20 +30 @@"), line(" ", "q")]);
    expect(lines.map((l) => [l.a, l.b])).toEqual([[undefined, undefined], [3, 4], [4, undefined], [undefined, 5], [undefined, 6], [undefined, undefined], [20, 30]]);
  });
  it("attaches a comment only to the exact file", () => {
    const c = (where: string) => ({ where, text: "x", blocking: false });
    expect(fileComments("src/a.ts", [c("src/a.ts:12"), c("src/a.ts"), c("src/a.tsx:3"), c("lib/src/a.ts:9"), c("")]).map((x) => x.line)).toEqual([12, undefined]);
  });
});
