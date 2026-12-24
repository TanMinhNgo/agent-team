import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

export default defineConfig({
  ...base,
  test: { include: ["apps/server/src/**/*.integration.ts"], fileParallelism: false, testTimeout: 60_000, hookTimeout: 30_000 },
});
