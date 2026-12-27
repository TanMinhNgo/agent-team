import { CliKind } from "@agent-team/shared";

export interface Handover {
  kind: "work" | "review";
  cli: CliKind;
  reviewer: CliKind;
  /** Every CLI that has already worked on the task. */
  workers: readonly CliKind[];
  unavailable: ReadonlySet<CliKind>;
}

/** Picks who takes over a stage; a CLI that worked on the task never reviews it. */
export function nextCli({ kind, cli, reviewer, workers, unavailable }: Handover): CliKind | undefined {
  return CliKind.options.find(option => option !== cli && option !== reviewer && !unavailable.has(option) &&
    (kind === "work" || !workers.includes(option)));
}
