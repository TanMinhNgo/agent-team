import { it, expect } from "vitest";
import { StreamParser, parseEvents, parseLine } from "./stream-parser.js";

it("maps Antigravity tool steps and response deltas", () => {
  expect(parseLine('{"event":"step_update","step_type":"tool","tool_name":"read_file","tool_info":{"path":"README.md"}}'))
    .toEqual({ type: "tool", name: "read_file", payload: { path: "README.md" } });
  expect(parseLine('{"event":"step_update","step_type":"agent_response","text_delta":"Done"}'))
    .toEqual({ type: "message", text: "Done" });
});

it("expands Claude assistant text and tool calls in the same record", () => {
  const tool = { type: "tool_use", name: "Read", input: { file_path: "README.md" } };
  const line = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Checking" }, tool] } });
  expect(parseEvents(line)).toEqual([{ type: "message", text: "Checking" }, { type: "tool", name: "Read", payload: tool }]);
});

it("maps Codex responses without treating item warnings as turn failures", () => {
  const completed = (item: object) => parseLine(JSON.stringify({ type: "item.completed", item }));
  expect(completed({ type: "agent_message", text: "Done" })).toEqual({ type: "message", text: "Done" });
  const item = { type: "command_execution", exit_code: 0, aggregated_output: "2 tests passed" };
  expect(completed(item)).toEqual({ type: "tool", name: item.type, payload: item });
  expect(completed({ type: "error", message: "deprecated option" }).type).toBe("raw");
  expect(parseLine('{"type":"turn.completed","usage":{"output_tokens":10}}').type).toBe("result");
});

it("prioritizes CLI failures over a successful-looking result", () => {
  expect(parseLine('{"type":"result","subtype":"success","is_error":true,"result":"Login failed","payload":{}}'))
    .toEqual({ type: "error", message: "Login failed" });
  expect(parseLine('{"event":"result","result":{"status":"ERROR","error":"Denied"}}'))
    .toEqual({ type: "error", message: "Denied" });
  expect(parseLine('{"event":"result","result":{"status":"SUCCESS","response":"ok"}}').type).toBe("result");
});

it("handles every UTF-8 split, CRLF and unterminated final records", () => {
  const bytes = Buffer.from('{"type":"message","text":"café"}\r\n\nlog\n{"type":"error","message":"oops"}');
  for (let i = 0; i <= bytes.length; i++) {
    const parser = new StreamParser();
    expect([...parser.push(bytes.subarray(0, i)), ...parser.push(bytes.subarray(i)), ...parser.end()]).toEqual([
      { type: "message", text: "café" }, { type: "raw", line: "log" }, { type: "error", message: "oops" },
    ]);
    expect(parser.end()).toEqual([]);
  }
});
it("keeps malformed or unknown data and detects tool rejections", () => {
  for (const line of ["{", "null", '{"type":"new"}']) expect(parseLine(line)).toEqual({ type: "raw", line });
  expect(parseLine('{"type":"tool_call","result":{"rejected":{}}}').type).toBe("rejected");
  expect(parseLine('{"type":"thread.started","thread_id":"s"}')).toEqual({ type: "session", sessionId: "s" });
});
