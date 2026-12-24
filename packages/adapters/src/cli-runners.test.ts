import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { agentRunners, childEnvironment, cliArgs } from "./cli-runners.js";
import { cursorPermissions, permissionArgs, UnsupportedPermissions } from "./permissions.js";

it("passes an explicit environment allowlist to child processes", () => {
  expect(childEnvironment({ Path: "tools", SystemRoot: "system", DATABASE_URL: "secret",
    REDIS_URL: "secret", AGENT_WORKTREE_ROOT: "secret", NODE_OPTIONS: "secret", OPENAI_API_KEY: "secret" }))
    .toEqual({ Path: "tools", SystemRoot: "system" });
});

it.each([
  { late: undefined, expected: undefined },
  { late: { type: "error", message: "Stream failed after the answer" }, expected: "process" },
  { late: { type: "rejected", reason: "Command denied" }, expected: "permissions" },
])("classifies errors in stream order ($expected)", async ({ late, expected }) => {
  const dir = await mkdtemp(join(tmpdir(), "agent-team-reconnect-"));
  try {
    const file = join(dir, "agent.mjs");
    const events = [
      { type: "error", message: "Reconnecting... 2/5 (stream disconnected ...)" },
      { type: "rate_limit_event", rate_limit_info: { status: "rejected" } },
      { type: "item.completed", item: { type: "agent_message", text: "The task was completed." } },
      { type: "turn.completed", usage: { input_tokens: 20, output_tokens: 6 } },
      ...(late ? [late] : []),
    ];
    await writeFile(file, "console.log(" + JSON.stringify(events.map(event => JSON.stringify(event)).join("\n")) + ");");
    vi.stubEnv("CODEX_CLI_PATH", file);
    const stream = agentRunners.codex.run({ cwd: dir, prompt: "Work", allowedTools: ["Read"] });
    expect(await stream.next()).toMatchObject({ value: { type: "error", message: events[0]!.message } });
    let item = await stream.next();
    while (!item.done) item = await stream.next();
    expect(item.value).toEqual({ exitCode: 0, errorKind: expected });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);

it("limits Claude tool exposure and strips shell and write rules from read-only roles", () => {
  const allowed = ["Read", "Grep", "Write", "Bash(npm test:*)"];
  const args = permissionArgs("claude", allowed, true);
  expect(args.slice(args.indexOf("--tools"))).toEqual(["--tools", "Read,Grep", "--allowedTools", "Read", "Grep"]);
  expect(permissionArgs("claude", allowed, false)).toContain("Bash(npm test:*)");
  expect(() => permissionArgs("claude", ["Bash"], false)).toThrow(UnsupportedPermissions);
  expect(() => permissionArgs("claude", ["Bash(npm test; git push)"], false)).toThrow(UnsupportedPermissions);
});

it("maps the shipped Codex, Cursor and Antigravity work roles", () => {
  const dev = ["Read", "Edit", "Write", "Bash(npm test:*)"];
  const writable = permissionArgs("codex", dev, false);
  expect(writable).toContain('sandbox_mode="workspace-write"');
  expect(writable).toContain("sandbox_workspace_write.network_access=false");
  expect(writable).not.toContain("features.shell_tool=false");
  expect(permissionArgs("codex", dev, true)).toContain('sandbox_mode="read-only"');
  const qa = ["Read", "Grep", "Glob", "Bash(npm test:*)"];
  expect(permissionArgs("cursor", qa, false)).toEqual(["--trust"]);
  expect(cursorPermissions(qa, false).permissions).toMatchObject({ allow: ["Read(**)", "Shell(npm test)"], deny: ["Read(.env*)", "Write(**)"] });
  expect(cursorPermissions(dev, false).permissions.allow).toContain("Write(**)");
  expect(permissionArgs("cursor", qa, true)).toEqual(["--mode", "ask", "--trust"]);
  expect(cursorPermissions(dev, true).permissions.deny).toContain("Shell(*)");
  const agy = permissionArgs("agy", ["Read", "Edit", "Write", "Bash(docker compose:*)"], false);
  expect(agy.slice(0, 3)).toEqual(["--mode", "accept-edits", "--sandbox"]);
  expect(JSON.parse(agy.at(-1)!)).toEqual({ permissions: { allow: ["command(docker compose)"] } });
  expect(permissionArgs("agy", dev, true)).toContain("plan");
  expect(() => permissionArgs("codex", ["UnknownTool"], false, "dev-be")).toThrow(/UnknownTool.*dev-be/);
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
    vi.stubEnv("AGY_PROFILE_DIR", join(dir, "profile"));
    const stream = agentRunners.agy.run({ cwd: dir, prompt: "Inspect", readOnly: true,
      allowedTools: ["Read", "Grep", "Glob"], timeoutMs: 10_000 });
    expect(await stream.next()).toMatchObject({ done: false, value: { type: "result", payload: { response: "PTY was used" } } });
    expect(await stream.next()).toMatchObject({ done: true, value: { exitCode: 0, errorKind: undefined } });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);

it.each([true, false])("scopes the Cursor policy to one run (original config: %s)", async original => {
  const dir = await mkdtemp(join(tmpdir(), "agent-team-cursor-"));
  try {
    const cursor = join(dir, ".cursor");
    const config = join(cursor, "cli.json");
    const source = '{ "permissions": {"allow":["Shell(custom)"]} }\r\n';
    if (original) {
      await mkdir(cursor);
      await writeFile(config, source);
    }
    const fake = join(dir, "agent.mjs");
    await writeFile(fake, `
      import { readFileSync } from 'node:fs';
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      const policy = JSON.parse(readFileSync('.cursor/cli.json', 'utf8'));
      const allowed = policy.permissions.allow.includes('Shell(npm test)') &&
        /only shell commands allowed are "npm test"/.test(Buffer.concat(chunks).toString());
      console.log(JSON.stringify({ type: 'result', is_error: !allowed, result: 'checked' }));
    `);
    vi.stubEnv("CURSOR_CLI_PATH", fake);
    const stream = agentRunners.cursor.run({ cwd: dir, prompt: "Inspect", role: "qa",
      allowedTools: ["Read", "Bash(npm test:*)"] });
    expect(await stream.next()).toMatchObject({ value: { type: "result" } });
    expect(await stream.next()).toMatchObject({ done: true, value: { exitCode: 0 } });
    if (original) expect(await readFile(config, "utf8")).toBe(source);
    else await expect(readFile(config)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);

it("retains an isolated Antigravity profile for session resume", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agent-team-agy-resume-"));
  try {
    const fake = join(dir, "agent.mjs");
    await writeFile(fake, `
      import { existsSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const session = join(process.env.HOME, 'session');
      const resumed = process.argv.includes('--conversation');
      const good = !resumed || (existsSync(session) && process.argv.includes('test-session'));
      writeFileSync(session, 'session');
      console.log(JSON.stringify({ event: 'init', conversation_id: 'test-session' }));
      console.log(JSON.stringify({ event: 'result', result: { status: good ? 'SUCCESS' : 'ERROR' } }));
    `);
    vi.stubEnv("AGY_CLI_PATH", fake);
    for (const sessionId of [undefined, "test-session"]) {
      const stream = agentRunners.agy.run({ cwd: dir, prompt: "Work", sessionId, agyProfileDir: join(dir, "profile"),
        allowedTools: ["Read", "Edit", "Write", "Bash(npm test:*)"] });
      expect(await stream.next()).toMatchObject({ value: { type: "session", sessionId: "test-session" } });
      expect(await stream.next()).toMatchObject({ value: { type: "result" } });
      expect(await stream.next()).toMatchObject({ done: true, value: { exitCode: 0, errorKind: undefined } });
    }
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 20_000);
