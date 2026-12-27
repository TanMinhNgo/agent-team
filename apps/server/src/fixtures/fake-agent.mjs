import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const agy = process.argv.includes("--input-format");
if (agy) prompt = JSON.parse(prompt).message.content;
const codex = process.argv[2] === "exec";
const claude = process.argv.includes("--strict-mcp-config");
const resumed = process.argv.includes("--resume") || process.argv.includes("resume");
const send = object => process.stdout.write(JSON.stringify(object) + "\n");
const claudeResult = result => send({ type: "result", is_error: false, result });

if (codex && prompt.startsWith("Create a dependency-ordered")) {
  send({ type: "thread.started", thread_id: "fake-codex-lead" });
  for (const text of ["Inspecting the repository.", JSON.stringify({ tasks: [{
    id: "one", title: "One", goal: "plan", role: "dev", cli: "claude", reviewer: "codex",
    acceptanceCriteria: ["Chạy kiểm tra thành công."], maxAttempts: 2, dependsOn: [],
  }] })]) send({ type: "item.completed", item: { type: "agent_message", text } });
  send({ type: "turn.completed", usage: { input_tokens: 20, output_tokens: 10 } });
} else if (codex) {
  const task = JSON.parse(prompt.split("\n")[2]);
  if (task.goal === "handover-review") {
    send({ type: "thread.started", thread_id: "fake-quota-review" });
    send({ type: "turn.failed", error: { message: "Usage limit reached" } });
    process.exitCode = 1;
  } else if ((task.goal === "review-retry" || task.goal === "review-retry-manual") &&
    (!resumed || task.goal === "review-retry-manual" && process.argv.includes("fake-first-review"))) {
    send({ type: "thread.started", thread_id: resumed ? "fake-second-review" : "fake-first-review" });
    send({ type: "turn.failed", error: { message: "Network connection closed" } });
    process.exitCode = 1;
  } else {
    const verdict = task.goal === "review" && !resumed ? "changes_requested" : "approved";
    const changes = prompt.split("\n").find(line => line.startsWith("Human change requests"));
    if (task.goal === "human-history" && resumed && !changes?.includes(JSON.stringify(
      process.argv.includes("fake-first-change") ? ["Add --help", "Make --help concise"] : ["Add --help"]))) process.exit(1);
    send({ type: "thread.started", thread_id: task.goal === "human-history" && resumed ? "fake-first-change" : "fake-review" });
    send({ type: "item.completed", item: { type: "agent_message", text: task.goal === "invalid-review" ? "approved" : JSON.stringify({
      taskId: task.specId, verdict, summary: verdict === "approved" ? "Đạt yêu cầu." : "Cần cập nhật phần triển khai.",
      findings: verdict === "approved" ? [] : ["Hãy cập nhật tệp của tác vụ."],
      criteria: task.goal === "unmet-criterion" ? [{ index: 0, met: false, proof: "Thiếu cờ --help.", fix: "Thêm cờ --help." }] :
        task.goal === "human-history" ? [{ index: 0, met: true, proof: "Đã chạy npm test." }, { index: 1, met: true }] : undefined,
    }) } });
    send({ type: "turn.completed" });
  }
} else {
  send({ type: "system", subtype: "init", session_id: "fake-claude" });
  if (prompt.startsWith("Create a dependency-ordered")) {
    const scenario = /"idea": "([^"]+)"/.exec(prompt)?.[1];
    if (process.argv.includes("--trust")) {
      const { permissions } = JSON.parse(readFileSync(".cursor/cli.json", "utf8"));
      if (!process.argv.includes("ask") || !permissions.deny.includes("Write(**)")) process.exit(1);
    }
    if (scenario === "lead-quota" && !existsSync(".git/lead-quota")) {
      writeFileSync(".git/lead-quota", "");
      send({ type: "result", is_error: true, result: "Quota exhausted" });
    } else if (scenario === "invalid" && !prompt.includes('["Use a small plan"]') ||
      scenario === "plan-retry" && !prompt.includes("failed validation")) {
      claudeResult("missing plan");
    } else {
      const task = (id, dependsOn = []) => ({
        id, title: id, goal: scenario, role: "dev", cli: "claude", reviewer: "codex",
        acceptanceCriteria: scenario === "human-history" ? ["Chạy kiểm tra thành công.", "Có tài liệu.", "Có ví dụ."] :
          ["Chạy kiểm tra thành công."],
        maxAttempts: scenario === "human-history" ? 3 : 2, dependsOn,
      });
      claudeResult(JSON.stringify({ tasks: scenario === "dependent" ? [task("one"), task("two", ["one"])] :
        scenario === "handover-queued" ? [task("one"), task("two")] : [task("one")] }));
    }
  } else {
    const task = JSON.parse(prompt.split("\n")[2]);
    if (process.argv.includes("ask")) {
      claudeResult(JSON.stringify({ taskId: task.specId, verdict: "approved", summary: "Đạt yêu cầu.", findings: [] }));
    } else if (task.goal === "hang" && !resumed && claude) {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit", windowsHide: true });
      send({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { childPid: child.pid } }] } });
      await new Promise(resolve => setTimeout(resolve, 60_000));
    } else if (task.goal === "quota" && !resumed || claude && (task.goal === "handover" || task.goal === "handover-queued")) {
      writeFileSync("partial.txt", "unfinished");
      send({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } });
      send({ type: "result", is_error: true, result: "Quota exhausted" });
    } else {
      if (task.goal === "handover" && !prompt.includes("Another agent already worked on this task")) process.exit(1);
      if (task.goal === "human-history" && resumed && !prompt.includes(JSON.stringify(
        task.feedback === "Make --help concise" ? ["Add --help", "Make --help concise"] : ["Add --help"]))) process.exit(1);
      const value = task.goal === "exhausted" || task.goal === "verify-retry" && !prompt.includes("Missing --help flag")
        ? "FAIL" : "PASS";
      writeFileSync(task.id + ".txt", value);
      if (agy) for (const text_delta of ["Đã tri", "ển khai", " xong."]) {
        send({ event: "step_update", step_update: { step_type: "agent_response", text_delta } });
      }
      claudeResult("Đã triển khai tác vụ.");
    }
  }
}
