import type { RunUsage } from "@agent-team/shared";

/** Reads the token report of a CLI's final event. Each CLI names the fields, and counts cached input, its own way. */
export function runUsage(result: unknown): RunUsage | null {
  const { usage, total_cost_usd: cost } = (result ?? {}) as { usage?: Record<string, unknown>; total_cost_usd?: unknown };
  if (!usage) return null;
  const count = (key: string) => Math.max(0, Math.trunc(Number(usage[key]) || 0));
  return {
    // Codex alone includes cache reads in its input; Claude reports cache writes beside it.
    input: Math.max(0, count("input_tokens") - count("cached_input_tokens"))
      + count("cache_creation_input_tokens") + count("inputTokens") + count("cacheWriteTokens"),
    output: count("output_tokens") + count("outputTokens"),
    costUsd: typeof cost === "number" && cost >= 0 ? cost : null,
  };
}
