import { CliKind, type StatusView } from "@agent-team/shared";
import type { BotKind, BotState } from "@/components/bot";
import { leadStopped, type Project, type Task } from "./view";

type Job = { project: Project; task?: Task; kind: "work" | "review" | "verify" | "lead"; line: string };
export type Member = { kind: BotKind; name: string; state: BotState; label: string; jobs: Job[]; queue?: StatusView["queues"][number] };

export const CLI_NAME: Record<BotKind, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", agy: "Antigravity", verify: "Kiểm chứng" };
const STATE = { work: ["coding", "Đang viết code"], review: ["reviewing", "Đang review"], verify: ["coding", "Đang chạy test"], lead: ["planning", "Đang lập plan"] } as const;

/** What each CLI, and the verifier, is doing right now across all projects. */
export function crew(projects: Project[], queues: StatusView["queues"] = []): Member[] {
  const jobs = projects.flatMap((project): (Job & { by: BotKind })[] => [
    ...(project.phase === "planning" && !leadStopped(project)
      ? [{ by: project.leadCli, project, kind: "lead" as const, line: `Đang đọc ý tưởng của ${project.name}` }] : []),
    ...project.tasks.flatMap((task) => [
      ...task.runs.filter((r) => r.status === "running").map((r) => ({ by: r.cli, project, task, kind: r.kind, line: task.events.at(-1)?.text.split("\n")[0]?.slice(0, 160) || task.title })),
      ...(task.status === "verifying" ? [{ by: "verify" as const, project, task, kind: "verify" as const, line: "npm install, test, lint, build" }] : []),
    ]),
  ]);
  return [...CliKind.options, "verify" as const].map((kind) => {
    const mine = jobs.filter((j) => j.by === kind);
    const queue = queues.find((q) => q.cli === kind);
    const [state, label] = mine[0] ? STATE[mine[0].kind] : queue?.paused ? ["paused", "Hết hạn mức"] as const : ["idle", queue?.waiting ? "Đang chờ lượt" : "Đang rảnh"] as const;
    return { kind, name: CLI_NAME[kind], state, label, jobs: mine, queue };
  });
}
