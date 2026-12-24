import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

let prompt = "";
for await (const chunk of process.stdin) prompt += chunk;
const codex = process.argv[2] === "exec";
const resumed = process.argv.includes("--resume") || process.argv.includes("resume");
const send = object => process.stdout.write(JSON.stringify(object) + "\n");
const claudeResult = result => send({ type: "result", is_error: false, result });

if (codex) {
  const task = JSON.parse(prompt.split("\n")[2]);
  const verdict = task.goal === "review" && !resumed ? "changes_requested" : "approved";
  send({ type: "thread.started", thread_id: "fake-review" });
  send({ type: "item.completed", item: { type: "agent_message", text: task.goal === "invalid-review" ? "approved" : JSON.stringify({
    taskId: task.specId, verdict, summary: verdict === "approved" ? "Đạt yêu cầu." : "Cần cập nhật phần triển khai.",
    findings: verdict === "approved" ? [] : ["Hãy cập nhật tệp của tác vụ."],
  }) } });
  send({ type: "turn.completed" });
} else {
  send({ type: "system", subtype: "init", session_id: "fake-claude" });
  if (prompt.startsWith("Create a dependency-ordered")) {
    const scenario = /"idea": "([^"]+)"/.exec(prompt)?.[1];
    if (scenario === "invalid" || scenario === "plan-retry" && !prompt.includes("failed validation")) {
      claudeResult("missing plan");
    } else {
      const task = (id, dependsOn = []) => ({
        id, title: id, goal: scenario, role: "dev", cli: "claude", reviewer: "codex",
        acceptanceCriteria: ["Chạy kiểm tra thành công."], maxAttempts: 2, dependsOn,
      });
      claudeResult(JSON.stringify({ tasks: scenario === "dependent" ? [task("one"), task("two", ["one"])] : [task("one")] }));
    }
  } else {
    const task = JSON.parse(prompt.split("\n")[2]);
    if (task.goal === "hang" && !resumed) {
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit", windowsHide: true });
      send({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { childPid: child.pid } }] } });
      await new Promise(resolve => setTimeout(resolve, 60_000));
    } else if (task.goal === "quota" && !resumed) {
      send({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } });
      send({ type: "result", is_error: true, result: "Quota exhausted" });
    } else {
      const value = task.goal === "exhausted" || task.goal === "verify-retry" && !task.feedback?.includes("Kiểm tra thất bại")
        ? "FAIL" : "PASS";
      writeFileSync(task.id + ".txt", value);
      claudeResult("Đã triển khai tác vụ.");
    }
  }
}
