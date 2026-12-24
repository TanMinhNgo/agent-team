import { defineConfig } from "vitest/config";
import base from "./vitest.config.js";

export default defineConfig({
  ...base,
  test: { include: ["apps/server/src/**/*.integration.ts"], testTimeout: 10_000, hookTimeout: 20_000 },
});
