import { expect, it } from "vitest";
import { childEnvironment, cliArgs } from "./cli-runners.js";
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
