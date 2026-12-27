import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { verificationTail, verify } from "./verifier.js";

it("keeps both output tails within the limit and strips ANSI colors", () => {
  const stdout = Buffer.from("x".repeat(20_000) + "\u001b[31mTest assertion failed\u001b[0m");
  const stderr = Buffer.from("y".repeat(20_000) + "\nExit code 1");
  for (const limit of [600, 4000]) {
    const output = verificationTail(stdout, stderr, limit);
    expect(output.length).toBe(limit);
    expect(output).toContain("Test assertion failed\n");
    expect(output).toMatch(/Exit code 1$/);
    expect(output).not.toContain("\u001b");
  }
});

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
    const prepared = await verify(cwd, {}, true);
    expect(prepared.checks.map(check => check.name)).toEqual(["install"]);
    const result = await verify(cwd);
    expect(result.ok, result.note).toBe(true);
    expect(result.checks.map(check => check.name)).toEqual(["install", "test"]);
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
