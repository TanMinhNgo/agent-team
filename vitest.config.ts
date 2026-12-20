import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  // Tests import sibling packages from source, so no build is needed before `npm test`.
  resolve: {
    alias: {
      "@agent-team/shared": src("shared"),
      "@agent-team/core": src("core"),
      "@agent-team/adapters": src("adapters"),
    },
  },
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/server/src/**/*.test.ts", "scripts/**/*.test.ts", "apps/web/src/**/*.test.ts"],
    passWithNoTests: true,
  },
});
