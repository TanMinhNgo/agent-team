import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { agentRunners, childEnvironment, cliArgs } from "./cli-runners.js";
import { permissionArgs, UnsupportedPermissions } from "./permissions.js";

it("passes an explicit environment allowlist to child processes", () => {
  expect(childEnvironment({ Path: "tools", SystemRoot: "system", DATABASE_URL: "secret",
    REDIS_URL: "secret", AGENT_WORKTREE_ROOT: "secret", NODE_OPTIONS: "secret", OPENAI_API_KEY: "secret" }))
    .toEqual({ Path: "tools", SystemRoot: "system" });
});

it("limits Claude tool exposure and strips shell and write rules from read-only roles", () => {
  const allowed = ["Read", "Grep", "Write", "Bash(npm test:*)"];
  const args = permissionArgs("claude", allowed, true);
  expect(args.slice(args.indexOf("--tools"))).toEqual(["--tools", "Read,Grep", "--allowedTools", "Read", "Grep"]);
  expect(permissionArgs("claude", allowed, false)).toContain("Bash(npm test:*)");
  expect(() => permissionArgs("claude", ["Bash"], false)).toThrow(UnsupportedPermissions);
  expect(() => permissionArgs("claude", ["Bash(npm test; git push)"], false)).toThrow(UnsupportedPermissions);
});

it("fails closed when the CLI cannot enforce the role", () => {
  expect(() => permissionArgs("codex", ["Read", "Edit", "Write", "Bash(npm test:*)"], false))
    .toThrow(UnsupportedPermissions);
  for (const cli of ["cursor", "agy"] as const) {
    expect(() => permissionArgs(cli, ["Read", "Edit", "Write"], false)).toThrow(UnsupportedPermissions);
    expect(permissionArgs(cli, ["Read", "Grep", "Glob"], true)).toContain("--sandbox");
  }
});

it("uses stdin and keeps session identifiers out of option parsing", () => {
  const request = { cwd: ".", prompt: "long prompt", sessionId: "session-a", allowedTools: ["Read", "Grep", "Glob"] };
  expect(cliArgs("codex", request).slice(-3)).toEqual(["resume", "session-a", "-"]);
  expect(cliArgs("claude", request).slice(-2)).toEqual(["--resume", "session-a"]);
  expect(cliArgs("cursor", request).slice(-2)).toEqual(["--resume", "session-a"]);
  expect(cliArgs("agy", request).slice(-2)).toEqual(["--conversation", "session-a"]);
  expect(() => cliArgs("codex", { ...request, sessionId: "--last" })).toThrow();
});

it.runIf(process.platform === "win32")("falls back to a PTY when fake Antigravity requires a terminal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agent-team-pty-"));
  try {
    const file = join(dir, "agent.mjs");
    await writeFile(file, `
      import { existsSync } from 'node:fs';
      import { join } from 'node:path';
      if (!process.stdout.isTTY) process.exit(0);
      const configured = existsSync(join(process.env.HOME, '.gemini', 'config', 'mcp_config.json'));
      console.log(JSON.stringify({ event: 'result', result: {
        status: configured ? 'SUCCESS' : 'ERROR', response: 'PTY was used',
      } }));
    `);
    vi.stubEnv("AGY_CLI_PATH", file);
    const stream = agentRunners.agy.run({ cwd: dir, prompt: "Inspect", readOnly: true,
      allowedTools: ["Read", "Grep", "Glob"], timeoutMs: 10_000 });
    expect(await stream.next()).toMatchObject({ done: false, value: { type: "result", payload: { response: "PTY was used" } } });
    expect(await stream.next()).toMatchObject({ done: true, value: { exitCode: 0, errorKind: undefined } });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
