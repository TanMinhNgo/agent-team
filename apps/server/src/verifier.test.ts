import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { verify } from "./verifier.js";

it("installs local npm dependencies and runs only scripts defined by the repository", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "agent-team-verifier-"));
  try {
    const dependency = join(cwd, "dependency");
    await mkdir(dependency);
    await writeFile(join(dependency, "package.json"), '{"name":"local-check","version":"1.0.0","main":"index.cjs"}');
    await writeFile(join(dependency, "index.cjs"), "module.exports = true;");
    await writeFile(join(cwd, "package.json"), JSON.stringify({
      scripts: { test: "node check.cjs", other: "node -e \"process.exit(1)\"" },
      dependencies: { "local-check": "file:dependency" },
    }));
    await writeFile(join(cwd, "check.cjs"), 'if (!require("local-check")) process.exit(1);');
    const result = await verify(cwd);
    expect(result.ok, result.note).toBe(true);
    expect(result.checks.map(check => check.name)).toEqual(["test"]);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
