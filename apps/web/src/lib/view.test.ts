import { describe, expect, it } from "vitest";
import { clock, leadStopped, logLine, logLines, took } from "./view";

const ts = new Date(2026, 0, 2, 9, 5).toISOString();

describe("view helpers", () => {
  it("shows the date only for other days", () => {
    expect(clock(ts, new Date(2026, 0, 2, 20))).toBe("09:05");
    expect(clock(ts, new Date(2026, 0, 3))).toBe("02/01 09:05");
  });

  it("reports a stopped Lead only until the next attempt", () => {
    const item = (tone: "amber" | "red" | "blue") => ({ id: tone, ts, taskId: null, text: tone, tone });
    expect(leadStopped({ phase: "planning", feed: [item("red"), item("blue")] })).toBe("red");
    expect(leadStopped({ phase: "planning", feed: [item("amber")] })).toBe("amber");
    expect(leadStopped({ phase: "planning", feed: [item("blue"), item("red")] })).toBeNull();
    expect(leadStopped({ phase: "running", feed: [item("red")] })).toBeNull();
    expect(leadStopped({ phase: "planning", feed: [] })).toBeNull();
  });

  it("formats run duration and leaves active runs blank", () => {
    expect(took({ startedAt: "2026-01-01T00:00:00Z", finishedAt: "2026-01-01T00:00:42Z" })).toBe("42 giây");
    expect(took({ startedAt: "2026-01-01T00:00:00Z", finishedAt: null })).toBe("");
  });

  it("joins an Antigravity answer that was stored in pieces, and nothing else", () => {
    const run = (id: string, cli: "agy" | "codex") => ({ id, cli, kind: "work" as const, status: "succeeded" as const, attempt: 1, startedAt: ts, finishedAt: ts, sessionId: null, exitCode: 0, errorKind: null });
    const event = (runId: string, payload: { type: string; text?: string; name?: string }) => ({ id: "e", runId, ts, payload });
    const say = (runId: string, text: string) => event(runId, { type: "message", text });
    const lines = logLines([say("a", "check fai"), say("a", "led\n"), say("a", "x"), event("a", { type: "tool", name: "Read" }), say("a", "next"),
      say("b", "one"), say("b", "two")], [run("a", "agy"), run("b", "codex")]);
    expect(lines.map((l) => l.text)).toEqual(["check failed\nx", "Read", "next", "one", "two"]);
  });

  it("shows a result as its answer rather than raw JSON", () => {
    expect(logLine(ts, { type: "result", payload: { usage: {}, response: "Xong" } }).text).toBe("Xong");
    expect(logLine(ts, { type: "result", payload: { usage: 1 } }).text).toBe('{"usage":1}');
  });

  it.each([
    [{ type: "tool", name: "command_execution", payload: { command: "npm test" } }, "bash", "npm test"],
    [{ type: "tool", name: "Edit", payload: {} }, "edit", "Edit"],
    [{ type: "tool", name: "Read", payload: { type: "tool_use", input: { file_path: "src/index.js" } } }, "read", "src/index.js"],
    [{ type: "tool", name: "shellToolCall", payload: { shellToolCall: { args: { command: "npm test" } } } }, "bash", "npm test"],
    [{ type: "tool", name: "file_change", payload: { changes: [{ path: "cli.js" }] } }, "edit", "cli.js"],
    [{ type: "rejected", reason: "denied" }, "error", "denied"],
    [{ kind: "read", text: "brief.md" }, "read", "brief.md"],
    [{ something: "new" }, "system", "something"],
    [null, "system", ""],
  ])("maps %j", (payload, kind, text) => {
    const line = logLine(ts, payload);
    expect(line.kind).toBe(kind);
    expect(line.text).toContain(text);
  });
});
