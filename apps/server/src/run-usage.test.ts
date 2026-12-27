import { expect, it } from "vitest";
import { runUsage } from "./run-usage.js";

it("reads fresh tokens from every CLI's own report", () => {
  expect(runUsage({ total_cost_usd: 0.25, usage: { input_tokens: 8, cache_creation_input_tokens: 100, cache_read_input_tokens: 9000, output_tokens: 50 } }))
    .toEqual({ input: 108, output: 50, costUsd: 0.25 });
  expect(runUsage({ usage: { input_tokens: 1000, cached_input_tokens: 900, output_tokens: 7 } })).toEqual({ input: 100, output: 7, costUsd: null });
  expect(runUsage({ usage: { inputTokens: 30, outputTokens: 6, cacheReadTokens: 99, cacheWriteTokens: 2 } })).toEqual({ input: 32, output: 6, costUsd: null });
  expect(runUsage({ usage: { input_tokens: 20, output_tokens: 4, total_tokens: 24, cache_read_tokens: 99 } })).toEqual({ input: 20, output: 4, costUsd: null });
  expect(runUsage(null)).toBeNull();
  expect(runUsage({ response: "ok" })).toBeNull();
});
