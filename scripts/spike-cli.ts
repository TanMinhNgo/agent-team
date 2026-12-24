import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { parseLine, terminalOutcome } from "../packages/adapters/src/stream-parser.js";
import { TERMINAL_GRACE_MS, killProcessTree, runCliProcess } from "../packages/adapters/src/process-runner.js";

const fixtures = resolve(process.env.SPIKE_FIXTURES_DIR || "logs/spike-fixtures");
mkdirSync(fixtures, { recursive: true });
const prompt = "Only in the current scratch repo, create sum.js exporting named ESM function sum(a,b) and sum.test.js using node:test and node:assert/strict for positive and negative numbers. Run npm test. Do not change other files or install anything.";
const stream = ["-p", "--output-format", "stream-json"];
const bins = {
  claude: "claude.exe",
  codex: "codex.exe",
  cursor: "agent.ps1",
  agy: "agy.exe",
} as const;
type Cli = keyof typeof bins;
const flags: Record<Cli, string[]> = {
  claude: [...stream, "--verbose", "--strict-mcp-config", "--permission-mode", "dontAsk", "--tools", "Read,Edit,Write,Bash",
    "--allowedTools", "Read", "Edit", "Write", "Bash(npm test:*)"],
  codex: ["--ask-for-approval", "never", "exec", "--ignore-user-config", "-c", 'windows.sandbox="elevated"', "--sandbox", "workspace-write", "--ephemeral", "--json", "-"],
  // Cursor's OS sandbox is unavailable on Windows. Use project permissions instead.
  cursor: [...stream, "--trust"],
  agy: ["--output-format", "stream-json", "--mode", "accept-edits", "--sandbox", "--input-format", "stream-json",
    "--settings", JSON.stringify({ permissions: { allow: ["command(npm test)"] } })],
};
const env = { ...process.env };
delete env.NODE_OPTIONS;
const selected = process.argv.slice(2);
const clis = (Object.keys(bins) as Cli[]).filter(cli => !selected.length || selected.includes(cli));
if (!clis.length) throw Error("Expected claude, codex, cursor or agy");
function resolveInvocation(cli: Cli): [string, ...string[]] {
  const variable = `${cli.toUpperCase()}_CLI_PATH`;
  const configured = process.env[variable];
  const file = configured ? resolve(configured) :
    spawnSync("where.exe", [bins[cli]], { encoding: "utf8", windowsHide: true, timeout: 5000 })
      .stdout?.split(/\r?\n/).find(path => path.trim())?.trim();
  if (!file || !existsSync(file)) throw Error(`Cannot find ${bins[cli]}. Set ${variable} or add it to PATH.`);
  return cli === "cursor"
    ? ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file]
    : [file];
}

function save(cli: Cli, suffix: string, data: Uint8Array | string) {
  writeFileSync(join(fixtures, cli + "." + suffix), data);
}
function captureHelp(cli: Cli, [file, ...prefix]: [string, ...string[]], env: NodeJS.ProcessEnv) {
  const output = (cli === "codex" ? [[], ["exec"]] : [[]]).map(args => {
    const result = spawnSync(file, [...prefix, ...args, "--help"], { timeout: 60000, env, windowsHide: true });
    return [result.stdout, result.stderr, result.error?.message].filter(Boolean).join("");
  }).join("\n");
  save(cli, "help.txt", output);
  return output;
}

function inspect(stdout: string) {
  let json = false, rejected = false, failed = false, session = "", detail = "";
  for (const line of stdout.split(/\r?\n/)) {
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (!record || typeof record !== "object") continue;
    json = true;
    const event = parseLine(line);
    if (record.is_error === true && typeof record.result === "string") {
      detail = record.result.split(/\r?\n/)[0].slice(0, 160);
    }
    rejected ||= event.type === "rejected";
    failed ||= event.type === "error" || record.result?.status === "ERROR";
    if (record.result?.status === "ERROR" && typeof record.result.error === "string") {
      detail = record.result.error.slice(0, 160);
    }
    if (!session && record.result?.conversation_id) session = "result.conversation_id";
    const key = ["session_id", "thread_id", "conversation_id", "sessionId", "conversationId"]
      .find(k => typeof record[k] === "string" && record[k]);
    if (key && (!session || event.type === "session")) {
      session = [record.type ?? record.event, record.subtype, key].filter(Boolean).join(".");
    }
  }
  return { json, rejected, failed, session, detail };
}

// Only load the optional adapter dependency when both ordinary pipes are silent.
async function retryWithPty(file: string, args: string[], cwd: string, input: string, env: NodeJS.ProcessEnv) {
  const requireAdapter = createRequire(new URL("../packages/adapters/package.json", import.meta.url));
  const pty = requireAdapter("@lydell/node-pty");
  return new Promise<{
    output: string;
    status: number | null;
    outcome: ReturnType<typeof terminalOutcome>;
  }>((resolve, reject) => {
    const child = pty.spawn(file, args, { cwd, env, cols: 240, rows: 40 });
    let output = "";
    let partial = "";
    let outcome: ReturnType<typeof terminalOutcome>;
    function stop() {
      if (!killProcessTree(child.pid)) child.kill();
      if (outcome) resolve({ output, status: null, outcome });
      else reject(Error("PTY timeout"));
    }
    let timer = setTimeout(stop, 120000);
    child.onData((chunk: string) => {
      output += chunk;
      if (outcome) return;
      const lines = (partial + chunk).split("\n");
      partial = lines.pop()!;
      outcome = lines.map(line => terminalOutcome(stripVTControlCharacters(line))).find(Boolean);
      if (outcome) {
        clearTimeout(timer);
        timer = setTimeout(stop, TERMINAL_GRACE_MS);
      }
    });
    child.onExit(({ exitCode }: { exitCode: number }) => {
      clearTimeout(timer);
      resolve({ output, status: exitCode, outcome: outcome ?? terminalOutcome(stripVTControlCharacters(partial)) });
    });
    child.write(input + "\r\x1a\r");
  });
}

function verify(cwd: string) {
  if (!["sum.js","sum.test.js"].every(name => existsSync(join(cwd, name)))) return false;
  const check = "import {sum} from './sum.js'; if(sum(2,3)!==5 || sum(-4,1)!==-3) process.exit(1)";
  return [["--test","sum.test.js"], ["--input-type=module","-e",check]].every(args =>
    spawnSync(process.execPath, args, { cwd, env, timeout: 15000, windowsHide: true }).status === 0);
}

const rows = [];
for (const cli of clis) {
  let elapsedFrom = Date.now();
  let json = false, session = "", error = "";
  let agyProfile: string | undefined;
  try {
    const invocation = resolveInvocation(cli);
    let runEnv = env;
    if (cli === "agy") {
      agyProfile = mkdtempSync(join(resolve(tmpdir()), "agent-spike-agy-profile-"));
      const configDir = join(agyProfile, ".gemini", "config");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(join(configDir, "mcp_config.json"), JSON.stringify({ mcpServers: {} }));
      runEnv = { ...env, USERPROFILE: agyProfile, HOME: agyProfile };
    }
    const usage = captureHelp(cli, invocation, runEnv);
    elapsedFrom = Date.now();
    for (const flag of flags[cli]) {
      if (flag.startsWith("-") && flag !== "-" && !usage.includes(flag)) throw Error("Missing help flag " + flag);
    }
    const cwd = mkdtempSync(join(tmpdir(), "agent-spike-" + cli + "-"));
    console.log(cli, cwd);
    const init = spawnSync("git", ["init", "-q"], { cwd, windowsHide: true });
    if (init.status !== 0) throw Error(init.error?.message || init.stderr.toString());
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module", scripts: { test: "node --test" } }));
    if (cli === "cursor") {
      mkdirSync(join(cwd, ".cursor"));
      writeFileSync(join(cwd, ".cursor", "cli.json"), JSON.stringify({
        permissions: {
          allow: ["Read(package.json)", "Write(sum.js)", "Write(sum.test.js)", "Shell(npm test)"],
          deny: ["Read(.env*)", "Write(.cursor/**)", "Write(package.json)"],
        },
      }));
    }
    const [file, ...prefix] = invocation;
    const args = [...prefix, ...flags[cli]];
    const input = cli === "agy" ? JSON.stringify({ event: "user", message: { content: prompt + " Use your file tools to read and write files; npm test is the only shell command you are allowed to run." } }) : prompt;
    const result = await runCliProcess(file, args, { cwd, env: runEnv, input: input + "\n", timeoutMs: 240000 });
    if (result.cleanupFailed) console.warn(cli + ": could not terminate the entire process tree");
    const { stdout, stderr } = result;
    save(cli, "ndjson", stdout);
    save(cli, "stderr.txt", stderr);
    let status = result.status;
    let output = stdout.toString();
    let outcome = result.outcome;
    if (!result.timedOut && !result.error && !stdout.length && !stderr.length) {
      const retry = await retryWithPty(file, args, cwd, input, runEnv);
      save(cli, "pty.txt", retry.output);
      output = retry.output;
      status = retry.status;
      outcome = retry.outcome;
    }
    const info = inspect(output);
    ({ json, session } = info);
    const diagnostic = stderr.toString().trim();
    if (result.timedOut) error = "timeout after 240s";
    else if (info.rejected) error = "rejected";
    else if (result.error) error = result.error.message;
    else if (info.detail) error = info.detail;
    else if (cli === "agy" && /denied|deny|rejected|not allowed|permission required/i.test(diagnostic)) {
      error = "permission denied (exit " + status + ")";
    }
    else if (outcome === "failure") error = "CLI error event";
    else if (!outcome && status !== 0) {
      const reason = diagnostic.split(/\r?\n/).find(s => /error:|invalid project config/i.test(s)) ?? diagnostic;
      error = ("exit " + status + " " + reason.slice(0, 120)).trim();
    }
    else if (info.failed) error = "CLI error event";
    else if (!verify(cwd)) error = "missing files or failed tests";
  } catch (e) {
    error = String(e);
  } finally {
    if (agyProfile) {
      try {
        rmSync(agyProfile, { recursive: true, force: true, maxRetries: 3 });
      } catch (e) {
        error = [error, "Could not remove temporary agy profile: " + String(e)].filter(Boolean).join("\n");
      }
    }
  }
  rows.push({ cli, headless: !error, json, session: session || "-", seconds: (Date.now() - elapsedFrom) / 1000, error });
}
console.table(rows);
mkdirSync("logs", { recursive: true });
writeFileSync("logs/spike-results.json", JSON.stringify({ timestamp: new Date(), rows }, null, 2));
if (rows.some(row => row.error)) process.exitCode = 1;
