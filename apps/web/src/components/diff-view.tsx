"use client";

import { Fragment, useState } from "react";
import { Segmented } from "@/components/segmented";
import { fileComments, numbered, splitRows, type DiffLine } from "@/lib/diff";
import { useMediaQuery } from "@/lib/use-media-query";
import type { Task } from "@/lib/view";
import { cn } from "@/lib/utils";

const LINE: Record<DiffLine["kind"], string> = { "+": "bg-st-green/12", "-": "bg-st-red/10", " ": "", "@": "bg-fill text-ink-2" };
const sign = (l?: DiffLine) => <span className={l?.kind === "+" ? "text-st-green-ink" : "text-st-red-ink"}>{l?.kind === "+" || l?.kind === "-" ? l.kind : ""}</span>;
const num = (n?: number) => <span className="pr-2 text-right text-[11.5px] text-ink-3 select-none">{n}</span>;

/** A task's changes: files grouped by folder, the chosen file's diff, and the reviewer's comments at their lines. */
export function DiffView({ task }: { task: Task }) {
  const [picked, setPicked] = useState("");
  const [mode, setMode] = useState<"split" | "inline">("split");
  const roomy = useMediaQuery("(min-width: 1024px)");
  if (!task.files.length) return <p className="text-ink-2">Chưa có thay đổi nào trên nhánh này.</p>;

  const file = task.files.find((f) => f.path === picked) ?? task.files[0]!;
  const lines = numbered(file.lines ?? []);
  const split = roomy && mode === "split";
  const comments = fileComments(file.path, task.review?.comments);
  const shown = new Set(lines.flatMap((l) => (l.b ? [l.b] : [])));
  const note = (c: (typeof comments)[number], i: number) => (
    <p key={i} className={cn("border-y bg-fill px-3.5 py-2.5 font-sans text-[13px] leading-snug whitespace-normal", c.blocking && "border-l-2 border-l-st-red")}>
      <span className="font-semibold">Reviewer{c.blocking && ", phải sửa"}</span> {c.text}
    </p>
  );
  const at = (line?: number) => (line ? comments.filter((c) => c.line === line).map(note) : null);
  const dirs = [...new Set(task.files.map((f) => f.path.split("/").slice(0, -1).join("/")))];

  return (
    <div className="flex flex-col items-stretch gap-4 lg:flex-row lg:items-start">
      <nav aria-label="File thay đổi" className="elevated max-h-[260px] shrink-0 overflow-y-auto rounded-2xl bg-card p-2 lg:max-h-[70vh] lg:w-[250px]">
        {dirs.map((dir) => (
          <div key={dir}>
            <p title={dir} className="truncate px-2 pt-2 pb-1 font-mono text-[12px] text-ink-2">{dir || "/"}</p>
            {task.files.filter((f) => f.path.split("/").slice(0, -1).join("/") === dir).map((f) => (
              <button key={f.path} type="button" aria-current={f === file ? "true" : undefined} onClick={() => setPicked(f.path)}
                className={cn("flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] hover:bg-fill", f === file && "bg-pri-soft hover:bg-pri-soft")}>
                <span className="min-w-0 flex-1 truncate font-medium">{f.path.split("/").pop()}</span>
                <span className="text-[12px] tabular-nums"><span className="text-st-green-ink">+{f.add}</span> <span className="text-st-red-ink">−{f.del}</span></span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="elevated min-w-0 flex-1 overflow-hidden rounded-2xl bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
          <span className="min-w-0 font-mono text-[12.5px] font-medium break-all">{file.path}</span>
          {roomy && <Segmented label="Kiểu xem" value={mode} onChange={setMode} items={[{ value: "split", label: "Hai cột" }, { value: "inline", label: "Một cột" }]} />}
        </div>
        {comments.filter((c) => !c.line || !shown.has(c.line)).map(note)}
        <div className="max-h-[70vh] overflow-auto font-mono text-[12.5px] leading-[21px]">
          {!lines.length ? <p className="p-4 font-sans text-[13px] text-ink-2">Không có bản xem trước cho file này.</p>
            : split ? splitRows(lines).map((r, i) => (
              <Fragment key={i}>
                {r.hunk !== undefined ? <p className="truncate bg-fill px-3 text-ink-2">{r.hunk}</p> : (
                  <div className="grid grid-cols-2">
                    {([r.left, r.right] as const).map((l, side) => (
                      <div key={side} className={cn("grid grid-cols-[42px_16px_minmax(0,1fr)]", side === 0 && "border-r", l ? LINE[l.kind] : "bg-fill/60")}>
                        {num(side ? l?.b : l?.a)}{sign(l)}<span className="pr-2 break-all whitespace-pre-wrap">{l?.code}</span>
                      </div>
                    ))}
                  </div>
                )}
                {at(r.right?.b)}
              </Fragment>
            )) : lines.map((l, i) => (
              <Fragment key={i}>
                <div className={cn("grid min-w-[560px] grid-cols-[42px_42px_16px_1fr]", LINE[l.kind])}>{num(l.a)}{num(l.b)}{sign(l)}<span className="whitespace-pre">{l.code}</span></div>
                {at(l.b)}
              </Fragment>
            ))}
        </div>
      </div>
    </div>
  );
}
