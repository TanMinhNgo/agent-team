import type { CliKind } from "@agent-team/shared";

const reads = ["Read", "Grep", "Glob"];
const writes = ["Edit", "Write"];
const shell = /^Bash\([a-z\d][a-z\d _.-]*(?::\*)?\)$/i;

export class UnsupportedPermissions extends Error {}

export function shellCommands(tools: readonly string[]) {
  return [...new Set(tools.filter(tool => shell.test(tool)).map(tool => tool.slice(5, -1).replace(/:\*$/, "")))];
}

export function permissionArgs(cli: CliKind, allowedTools: readonly string[], readOnly: boolean, role?: string) {
  const unknown = allowedTools.find(tool => !reads.includes(tool) && !writes.includes(tool) && !shell.test(tool));
  if (unknown !== undefined) {
    throw new UnsupportedPermissions(`Công cụ "${unknown}" của vai trò "${role ?? "chưa xác định"}" không được hỗ trợ (${cli}).`);
  }
  const tools = [...new Set(readOnly ? allowedTools.filter(tool => reads.includes(tool)) : allowedTools)];
  if (cli === "claude") {
    const names = [...new Set(tools.map(tool => tool.split("(")[0]))];
    return ["--strict-mcp-config", "--setting-sources", "", "--permission-mode", "dontAsk",
      "--settings", JSON.stringify({ disableAllHooks: true, sandbox: { autoAllowBashIfSandboxed: false },
        permissions: { deny: ["Read(./.env*)", "Edit(./.git)", "Edit(./.git/**)"] } }),
      "--tools", names.join(","), ...(tools.length ? ["--allowedTools", ...tools] : [])];
  }
  const canEdit = writes.every(tool => tools.includes(tool));
  if (cli === "codex") {
    // Codex uses the OS sandbox for filesystem access. Its Bash allowlist is prompt guidance only.
    return ["-c", "mcp_servers={}", "-c", 'web_search="disabled"', "-c", 'approval_policy="never"',
      "-c", "sandbox_workspace_write.network_access=false",
      "-c", 'sandbox_mode="' + (canEdit ? "workspace-write" : "read-only") + '"'];
  }
  if (cli === "cursor") return readOnly ? ["--mode", "ask", "--trust"] : ["--trust"];
  return canEdit
    ? ["--mode", "accept-edits", "--sandbox", "--settings", JSON.stringify({ permissions: {
      allow: shellCommands(tools).map(command => `command(${command})`),
    } })]
    : ["--mode", "plan", "--sandbox", "--settings", JSON.stringify({ permissions: {
      deny: ["command(*)", "unsandboxed(*)", "write_file(*)", "execute_url(*)", "read_url(*)", "mcp(*)"],
    } })];
}

export function cursorPermissions(tools: readonly string[], readOnly: boolean) {
  const canEdit = !readOnly && writes.every(tool => tools.includes(tool));
  const commands = readOnly ? [] : shellCommands(tools);
  return { permissions: {
    allow: ["Read(**)", ...(canEdit ? ["Write(**)"] : []), ...commands.map(command => `Shell(${command})`)],
    deny: ["Read(.env*)", ...(canEdit ? ["Write(.cursor/**)", "Write(.git/**)"] : ["Write(**)"]),
      ...(commands.length ? [] : ["Shell(*)"])],
  } };
}
