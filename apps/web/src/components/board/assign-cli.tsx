"use client";

import { CliKind, type ReassignTaskRequest } from "@agent-team/shared";
import { useState } from "react";
import { ActionError } from "@/components/load-state";
import { Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { api, useAction, useStatus } from "@/lib/api";
import type { Project, Task } from "@/lib/view";

/** Lets a person move an approved task to other CLIs; the server does the same by itself when one runs out of quota. */
export function AssignCli({ task, project }: { task: Task; project: Project }) {
  const { data: status } = useStatus();
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState<Partial<ReassignTaskRequest>>({});
  if (project.phase !== "running" || task.status === "done") return null;

  const next = { cli: task.cli, reviewer: task.reviewer, ...draft };
  const changed = next.cli !== task.cli || next.reviewer !== task.reviewer;
  const same = next.cli === next.reviewer;
  const running = task.runs.some((r) => r.status === "running");
  const held = [next.cli, next.reviewer].filter((cli) => status?.queues.some((q) => q.cli === cli && q.paused > 0));
  const hint = running ? "Dừng lượt chạy để đổi CLI."
    : same ? "CLI làm và CLI review phải khác nhau."
      : held.length ? `${held.join(", ")} đang hết hạn mức. Task sẽ được bàn giao cho CLI khác, hoặc chờ nếu không còn CLI phù hợp.`
        : null;

  return (
    <section aria-label="CLI phụ trách">
      <h3 className="text-[17px] font-semibold">CLI phụ trách</h3>
      <div className="mt-2 grid grid-cols-2 gap-2.5">
        {([["cli", "Làm"], ["reviewer", "Review"]] as const).map(([key, label]) => (
          <div key={key} className="flex min-w-0 flex-col gap-1 text-[14px]">
            <span aria-hidden className="text-ink-2">{label}</span>
            <Pick label={`CLI ${label.toLowerCase()} ${task.id}`} value={next[key]} options={CliKind.options} disabled={running || busy}
              invalid={same && key === "reviewer"} onChange={(v) => setDraft((d) => ({ ...d, [key]: CliKind.parse(v) }))} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-col items-start gap-2" aria-live="polite">
        {hint && <p className="text-[14px] leading-snug text-ink-2">{hint}</p>}
        {changed && !running && (
          <Button className="h-10 rounded-xl px-4 text-[15px]" disabled={busy || same}
            onClick={async () => { if (await run(() => api.reassign(project.id, task.uid, next))) setDraft({}); }}>
            {busy ? "Đang đổi…" : "Đổi CLI"}
          </Button>
        )}
        <ActionError message={error} />
      </div>
    </section>
  );
}
