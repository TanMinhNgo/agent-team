import { AgentEvent } from "@agent-team/shared";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function isAgyDenial(record: Record<string, unknown>): boolean {
  const result = asRecord(record.result);
  return record.event === "result" && result?.status === "SUCCESS" &&
    Array.isArray(result.denied_actions) && result.denied_actions.length > 0;
}

export function terminalOutcome(line: string): "success" | "failure" | undefined {
  let record;
  try { record = asRecord(JSON.parse(line)); } catch { return undefined; }
  if (!record) return undefined;
  if (record.type === "rate_limit_event" && isQuotaRejection(record)) return "failure";
  if (record.type === "turn.completed") return "success";
  if (record.type === "turn.failed") return "failure";
  if (record.type !== "result" && record.event !== "result") return undefined;
  return isAgyDenial(record) || record.is_error === true || asRecord(record.result)?.status === "ERROR" ||
    (typeof record.subtype === "string" && /^error(?:_|$)/.test(record.subtype))
    ? "failure" : "success";
}

export function parseLine(line: string): AgentEvent {
  return parseEvents(line)[0]!;
}

export function parseEvents(line: string): AgentEvent[] {
  let data: unknown;
  try { data = JSON.parse(line); } catch { return [{ type: "raw", line }]; }
  const record = asRecord(data);
  if (record?.type === "assistant") {
    const blocks = asRecord(record.message)?.content;
    if (Array.isArray(blocks)) {
      const events = blocks.flatMap((value: unknown): AgentEvent[] => {
        const block = asRecord(value);
        if (block?.type === "text" && typeof block.text === "string") return [{ type: "message", text: block.text }];
        if (block?.type === "tool_use" && typeof block.name === "string" && block.name.trim()) {
          return [AgentEvent.parse({ type: "tool", name: block.name, payload: block })];
        }
        return [];
      });
      if (events.length) return events;
    }
  }
  return [parseRecord(record, line)];
}

function parseRecord(record: Record<string, unknown> | undefined, line: string): AgentEvent {
  if (record) {
    const result = asRecord(record.result);
    if (record.is_error === true || record.event === "error" ||
        (record.event === "result" && result?.status === "ERROR") || record.type === "turn.failed") {
      const detail = result?.error ?? asRecord(record.error)?.message ?? record.result ?? record.message;
      return { type: "error", message: typeof detail === "string" && detail.trim() ? detail.trim() : line };
    }
    const event = AgentEvent.safeParse(record);
    if (event.success) return event.data;
    if (isAgyDenial(record) || record.type === "rejected" || record.subtype === "rejected" ||
        record.event === "rejected" || (result?.rejected != null && result.rejected !== false) ||
        (record.type === "tool_call" && /"rejected"\s*:\s*\{/.test(line))) {
      return { type: "rejected", reason: line };
    }
    if (record.type === "rate_limit_event" && isQuotaRejection(record)) {
      return { type: "error", message: "Quota exhausted" };
    }
    if (record.type === "error") return { type: "error", message: typeof record.message === "string" && record.message.trim() ? record.message : line };
    if (record.type === "item.completed" || record.type === "item.started") {
      const item = asRecord(record.item);
      if (record.type === "item.completed" && item?.type === "agent_message" && typeof item.text === "string") {
        return { type: "message", text: item.text };
      }
      if (item?.type === "command_execution" || item?.type === "file_change" || item?.type === "mcp_tool_call") {
        return AgentEvent.parse({ type: "tool", name: item.type, payload: item });
      }
    }
    const tools = asRecord(record.tool_call);
    if (record.event === "step_update" || record.type === "step_update") {
      const step = asRecord(record.step_update) ?? asRecord(record.step) ?? record;
      const name = step.tool_name;
      if (step.step_type === "tool" && typeof name === "string" && name.trim()) {
        return AgentEvent.parse({ type: "tool", name, payload: step.tool_info ?? step });
      }
      if (step.step_type === "agent_response" && typeof step.text_delta === "string") {
        return { type: "message", text: step.text_delta };
      }
    }
    if (record.type === "tool_call" && tools && Object.keys(tools).length) {
      return AgentEvent.parse({ type: "tool", name: Object.keys(tools)[0], payload: tools });
    }
    if (record.event === "message" && typeof record.message === "string") return { type: "message", text: record.message };
    if (record.event === "tool_call") {
      const name = record.name ?? asRecord(record.tool_call)?.name;
      if (typeof name === "string" && name.trim()) return AgentEvent.parse({ type: "tool", name, payload: record });
    }
    if (record.type === "turn.completed" || (record.type === "result" && (record.is_error === false || record.subtype === "success")) ||
        (record.event === "result" && result?.status === "SUCCESS")) {
      return AgentEvent.parse({ type: "result", payload: result ?? record });
    }
    if (record.type === "thread.started" || record.subtype === "init" || record.event === "init") {
      const sessionId = record.thread_id ?? record.session_id ?? record.conversation_id ?? record.sessionId;
      if (typeof sessionId === "string" && sessionId.trim()) return { type: "session", sessionId };
    }
  }
  // Preserve unrecognized vendor records until a dedicated adapter handles them.
  return { type: "raw", line };
}

function isQuotaRejection(record: Record<string, unknown>) {
  const rateLimit = asRecord(record.rate_limit_info);
  return rateLimit?.status === "rejected" && rateLimit.overageStatus !== "allowed";
}

export class StreamParser {
  private readonly decoder = new TextDecoder();
  private pending = "";

  push(chunk: Uint8Array | string): AgentEvent[] {
    const text = typeof chunk === "string" ? this.decoder.decode() + chunk :
      this.decoder.decode(chunk, { stream: true });
    const lines = (this.pending + text).split("\n");
    this.pending = lines.pop()!;
    return lines.filter(line => line !== "" && line !== "\r").flatMap(line => parseEvents(line.replace(/\r$/, "")));
  }

  end(): AgentEvent[] {
    const tail = this.pending + this.decoder.decode();
    this.pending = "";
    return tail ? parseEvents(tail.replace(/\r$/, "")) : [];
  }
}
