import type { CliKind } from "@agent-team/shared";

const reads = ["Read", "Grep", "Glob"];
const writes = ["Edit", "Write"];
const shell = /^Bash\([a-z\d][a-z\d _.-]*(?::\*)?\)$/i;

export class UnsupportedPermissions extends Error {}

export function permissionArgs(cli: CliKind, allowedTools: readonly string[], readOnly: boolean) {
  const unsupported = () => new UnsupportedPermissions("CLI không thể áp dụng quyền công cụ đã cấu hình: " + cli);
  if (allowedTools.some(tool => !reads.includes(tool) && !writes.includes(tool) && !shell.test(tool))) throw unsupported();
  const tools = [...new Set(readOnly ? allowedTools.filter(tool => reads.includes(tool)) : allowedTools)];
  if (cli === "claude") {
    const names = [...new Set(tools.map(tool => tool.split("(")[0]))];
    return ["--strict-mcp-config", "--setting-sources", "", "--permission-mode", "dontAsk",
      "--settings", JSON.stringify({ disableAllHooks: true, sandbox: { autoAllowBashIfSandboxed: false },
        permissions: { deny: ["Read(./.env*)", "Edit(./.git)", "Edit(./.git/**)"] } }),
      "--tools", names.join(","), ...(tools.length ? ["--allowedTools", ...tools] : [])];
  }
  if (cli === "codex") {
    // Shell sandboxing constrains filesystem access but cannot enforce Bash command allowlists.
    if (tools.some(tool => shell.test(tool))) throw unsupported();
    const canEdit = writes.every(tool => tools.includes(tool));
    if (!canEdit && writes.some(tool => tools.includes(tool))) throw unsupported();
    return ["-c", "features.shell_tool=false", "-c", "features.apply_patch_freeform=" + canEdit,
      "-c", "mcp_servers={}", "-c", 'web_search="disabled"', "-c", 'approval_policy="never"',
      "-c", 'sandbox_mode="' + (canEdit ? "workspace-write" : "read-only") + '"'];
  }
  // These modes expose the full set of workspace discovery tools together.
  if (tools.length !== reads.length || reads.some(tool => !tools.includes(tool))) throw unsupported();
  return cli === "cursor"
    ? ["--mode", "ask", "--sandbox", "enabled"]
    : ["--mode", "plan", "--sandbox", "--settings", JSON.stringify({ permissions: {
      deny: ["command(*)", "unsandboxed(*)", "write_file(*)", "execute_url(*)", "read_url(*)", "mcp(*)"],
    } })];
}
