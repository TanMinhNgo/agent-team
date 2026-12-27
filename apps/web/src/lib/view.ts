import type { CliKind, ProjectDetail, RunView, TaskEvidence, TaskStatus, TaskView } from "@agent-team/shared";

export type LogKind = "init" | "message" | "read" | "edit" | "bash" | "tool" | "result" | "error" | "system";
export type LogLine = { t: string; kind: LogKind; text: string };

/** Task as the screens use it: labelled by its plan id (T1), linked by its database id. */
export type Task = {
  uid: string; id: string; title: string; goal: string; role: string; cli: CliKind; reviewer: CliKind;
  status: TaskStatus; dependsOn: string[]; attempts: number; maxAttempts: number;
  criteria: TaskEvidence["criteria"]; checks: TaskEvidence["checks"]; files: TaskEvidence["files"];
  review?: TaskEvidence["review"]; runs: RunView[]; events: LogLine[];
  note: string | null; branch: string | null; mergedSha: string | null;
  pr?: TaskView["pr"]; prError?: string | null;
};
export type Project = Omit<ProjectDetail, "tasks"> & { tasks: Task[] };

const pad = (n: number) => String(n).padStart(2, "0");
export function clock(ts: string, now = new Date()) {
  const d = new Date(ts);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === now.toDateString() ? time : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${time}`;
}
export function took(run: Pick<RunView, "startedAt" | "finishedAt">) {
  if (!run.finishedAt) return "";
  const s = Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000));
  return s < 60 ? `${s} giây` : `${Math.round(s / 60)} phút`;
}

const TOOL_KIND: [RegExp, LogKind][] = [[/read|grep|glob|list|view/i, "read"], [/edit|write|patch|file_change/i, "edit"], [/bash|shell|command|terminal/i, "bash"]];
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));

const TOOL_TARGET = ["command", "CommandLine", "file_path", "filePath", "path", "pattern", "query"];
/** Each CLI nests its tool input differently; the first familiar field is what a person wants to read. */
function toolTarget(value: unknown, depth = 0): string | undefined {
  if (!value || typeof value !== "object" || depth > 5) return undefined;
  const record = value as Record<string, unknown>;
  for (const key of TOOL_TARGET) if (typeof record[key] === "string" && record[key]) return record[key];
  for (const child of Object.values(record)) { const found = toolTarget(child, depth + 1); if (found) return found; }
  return undefined;
}

/** Stored payloads are normalized agent events; anything unknown is still shown rather than dropped. */
export function logLine(ts: string, payload: unknown): LogLine {
  const t = clock(ts);
  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  switch (p.type) {
    case "session": return { t, kind: "init", text: `session ${str(p.sessionId)}` };
    case "message": return { t, kind: "message", text: str(p.text) };
    case "tool": {
      const name = str(p.name);
      return { t, kind: TOOL_KIND.find(([re]) => re.test(name))?.[1] ?? "tool", text: (toolTarget(p.payload) ?? name).slice(0, 400) };
    }
    case "result": {
      const body = (p.payload && typeof p.payload === "object" ? p.payload : {}) as Record<string, unknown>;
      return { t, kind: "result", text: str(body.response ?? body.result ?? p.payload).slice(0, 400) };
    }
    case "rejected": return { t, kind: "error", text: `Bị từ chối quyền: ${str(p.reason)}`.slice(0, 400) };
    case "error": return { t, kind: "error", text: str(p.message) };
    case "raw": return { t, kind: "system", text: str(p.line).slice(0, 400) };
  }
  const kinds: LogKind[] = ["init", "read", "edit", "bash", "result", "error", "system"];
  return { t, kind: kinds.find((k) => k === p.kind) ?? "system", text: typeof p.text === "string" ? p.text : str(payload).slice(0, 400) };
}

/** Antigravity's older logs hold one answer as many tiny messages; join them back into the text a person can read. */
export function logLines(events: TaskView["events"], runs: TaskView["runs"]): LogLine[] {
  const lines: LogLine[] = [];
  let previous: string | undefined;
  for (const e of events) {
    const line = logLine(e.ts, e.payload);
    const streamed = line.kind === "message" && runs.some((r) => r.id === e.runId && r.cli === "agy") ? e.runId : undefined;
    if (streamed && streamed === previous) lines.at(-1)!.text += line.text;
    else lines.push(line);
    previous = streamed;
  }
  return lines;
}

export function toProject(detail: ProjectDetail): Project {
  const specId = new Map(detail.tasks.map((t) => [t.id, t.specId]));
  const task = ({ id, specId: label, evidence, acceptanceCriteria, dependsOn, runs, events, ...rest }: TaskView): Task => ({
    ...rest, uid: id, id: label,
    dependsOn: dependsOn.map((d) => specId.get(d) ?? d),
    criteria: evidence?.criteria.length ? evidence.criteria : acceptanceCriteria.map((text) => ({ text, met: null })),
    checks: evidence?.checks ?? [], files: evidence?.files ?? [], review: evidence?.review,
    // The API returns newest first; people read runs and logs top to bottom.
    runs: runs.toReversed(), events: logLines(events.toReversed(), runs),
  });
  return { ...detail, tasks: detail.tasks.map(task) };
}

/** Why the Lead is no longer planning. The feed is newest first, and the server logs every ended run as amber or red. */
export function leadStopped({ phase, feed }: Pick<Project, "phase" | "feed">) {
  const last = feed[0];
  return phase === "planning" && last && (last.tone === "amber" || last.tone === "red") ? last.text : null;
}
