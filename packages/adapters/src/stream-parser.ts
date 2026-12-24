import { AgentEvent } from "@agent-team/shared";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function isAgyDenial(record: Record<string, unknown>): boolean {
  const result = asRecord(record.result);
  return record.event === "result" && result?.status === "SUCCESS" &&
    Array.isArray(result.denied_actions) && result.denied_actions.length > 0 &&
    (result.response == null || (typeof result.response === "string" && !result.response.trim()));
}

export function terminalOutcome(line: string): "success" | "failure" | undefined {
  let record;
  try { record = asRecord(JSON.parse(line)); } catch { return undefined; }
  if (!record) return undefined;
  if (record.type === "turn.completed") return "success";
  if (record.type === "turn.failed") return "failure";
  if (record.type !== "result" && record.event !== "result") return undefined;
  return isAgyDenial(record) || record.is_error === true || asRecord(record.result)?.status === "ERROR" ||
    (typeof record.subtype === "string" && /^error(?:_|$)/.test(record.subtype))
    ? "failure" : "success";
}

export function parseLine(line: string): AgentEvent {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    return { type: "raw", line };
  }
  const record = asRecord(data);
  if (record) {
    const result = asRecord(record.result);
    if (record.is_error === true || record.event === "error" ||
        (record.event === "result" && result?.status === "ERROR") || record.type === "turn.failed") {
      const detail = result?.error ?? asRecord(record.error)?.message ?? record.result ?? record.message;
      return { type: "error", message: typeof detail === "string" && detail.trim() ? detail.trim() : line };
    }
    const event = AgentEvent.safeParse(data);
    if (event.success) return event.data;
    if (isAgyDenial(record) || record.type === "rejected" || record.subtype === "rejected" ||
        record.event === "rejected" || (result?.rejected != null && result.rejected !== false) ||
        (record.type === "tool_call" && /"rejected"\s*:\s*\{/.test(line))) {
      return { type: "rejected", reason: line };
    }
    if (record.type === "error") return { type: "error", message: line };
    if (record.type === "item.completed") {
      const item = asRecord(record.item);
      if (item?.type === "agent_message" && typeof item.text === "string") {
        return { type: "message", text: item.text };
      }
      if (item?.type === "command_execution" || item?.type === "file_change" || item?.type === "mcp_tool_call") {
        return AgentEvent.parse({ type: "tool", name: item.type, payload: item });
      }
    }
    if (record.type === "turn.completed" || (record.type === "result" && record.is_error === false) ||
        (record.event === "result" && result?.status === "SUCCESS")) {
      return AgentEvent.parse({ type: "result", payload: result ?? record });
    }
    if (record.type === "thread.started" || record.subtype === "init" || record.event === "init") {
      const sessionId = record.thread_id ?? record.session_id ?? record.conversation_id;
      if (typeof sessionId === "string" && sessionId.trim()) return { type: "session", sessionId };
    }
  }
  // Preserve unrecognized vendor records until a dedicated adapter handles them.
  return { type: "raw", line };
}

export class StreamParser {
  private readonly decoder = new TextDecoder();
  private pending = "";

  push(chunk: Uint8Array | string): AgentEvent[] {
    const text = typeof chunk === "string" ? this.decoder.decode() + chunk :
      this.decoder.decode(chunk, { stream: true });
    const lines = (this.pending + text).split("\n");
    this.pending = lines.pop()!;
    return lines.filter(line => line !== "" && line !== "\r").map(line => parseLine(line.replace(/\r$/, "")));
  }

  end(): AgentEvent[] {
    const tail = this.pending + this.decoder.decode();
    this.pending = "";
    return tail ? [parseLine(tail.replace(/\r$/, ""))] : [];
  }
}
