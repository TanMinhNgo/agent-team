import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AgentEvent, CliKind } from "@agent-team/shared";
import { StreamParser, parseEvents, parseLine, terminalOutcome } from "./stream-parser.js";

function fixture(name: string) {
  return readFileSync(new URL("../fixtures/" + name, import.meta.url));
}

it.each(CliKind.options)("detects terminal outcomes in the %s capture", cli => {
  const outcomes = fixture(cli + ".ndjson").toString().split(/\r?\n/).map(terminalOutcome).filter(Boolean);
  expect(outcomes).toEqual(cli === "agy" ? [] : ["success"]);
});

it.each([
  ['{"event":"result","result":{"status":"SUCCESS"}}', "success"],
  ['{"event":"result","result":{"status":"ERROR"}}', "failure"],
  ['{"type":"result","is_error":true}', "failure"],
  ['{"type":"result","subtype":"error_max_turns"}', "failure"],
  ['{"type":"turn.failed"}', "failure"],
  ['{"type":"error"}', undefined],
  ['{"type":"item.completed","item":{"type":"result"}}', undefined],
  ["{", undefined],
] as const)("classifies %s", (line, outcome) => {
  expect(terminalOutcome(line)).toBe(outcome);
});

it.each(CliKind.options)("parses %s captures without losing records across chunks", cli => {
  const stdout = fixture(cli + ".ndjson");
  const stderr = fixture(cli + ".stderr.txt");
  expect(stdout.length + stderr.length).toBeGreaterThan(0);
  for (const bytes of [stdout, stderr]) {
    const parser = new StreamParser();
    const events: AgentEvent[] = [];
    for (let i = 0; i < bytes.length; i += 37) events.push(...parser.push(bytes.subarray(i, i + 37)));
    events.push(...parser.end());
    const lines = bytes.toString().split(/\r?\n/).filter(Boolean);
    expect(events).toEqual(lines.flatMap(parseEvents));
    for (const event of events) AgentEvent.parse(event);
    for (const line of lines.filter(line => !line.startsWith("{"))) {
      expect(events).toContainEqual({ type: "raw", line });
    }
  }
});

it("maps recorded session IDs to session events", () => {
  const events = CliKind.options.flatMap(cli => fixture(cli + ".ndjson").toString().split(/\r?\n/));
  const init = events.filter(line => /"subtype"\s*:\s*"init"|"event"\s*:\s*"init"|"type"\s*:\s*"thread.started"/.test(line));
  expect(init.length).toBeGreaterThan(0);
  for (const line of init) {
    const record = JSON.parse(line);
    expect(parseLine(line)).toEqual({ type: "session", sessionId: record.thread_id ?? record.session_id ?? record.conversation_id });
  }
});

it("recognizes Antigravity errors and Cursor rejections", () => {
  expect(parseLine('{"event":"result","result":{"status":"ERROR"}}').type).toBe("error");
  expect(parseLine('{"type":"tool_call","tool_call":{"shellToolCall":{"result":{"rejected":{}}}}}').type).toBe("rejected");
  expect(parseLine('{"type":"tool_call","result":{"rejected":false}}').type).toBe("raw");
});

it("rejects an empty agy success with denied actions", () => {
  const result = { status: "SUCCESS", response: "", denied_actions: [{ tool: "shell" }] };
  const line = JSON.stringify({ event: "result", result });
  expect(terminalOutcome(line)).toBe("failure");
  expect(parseLine(line).type).toBe("rejected");
  expect(terminalOutcome(JSON.stringify({ event: "result", result: { ...result, response: "Done" } })))
    .toBe("failure");
});
