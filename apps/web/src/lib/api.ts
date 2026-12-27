"use client";

import {
  ApiErrorResponse, ProjectDetail, ProjectList, ProjectStreamMessage, ProjectSummary, RunEventList, RunList, SettingsView, StatusView,
} from "@agent-team/shared";
import type {
  CliConcurrency, ConnectGithubRequest, CreateProjectRequest, EditPlanTaskRequest, ReassignTaskRequest, RuleParams, SettingsRoles,
} from "@agent-team/shared";
import { useCallback, useEffect, useState } from "react";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000/api";
type Schema<T> = { parse(value: unknown): T };

export class ApiError extends Error {
  constructor(message: string, readonly code?: ApiErrorResponse["code"]) { super(message); }
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(BASE + path, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new ApiError("Không kết nối được server. Chạy npm run dev:server rồi thử lại.");
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body;
  const parsed = ApiErrorResponse.safeParse(body);
  if (!parsed.success) throw new ApiError(`Server trả lỗi ${res.status}.`);
  const where = parsed.data.issues?.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new ApiError(where ? `${parsed.data.message} (${where})` : parsed.data.message, parsed.data.code);
}

const send = (method: "POST" | "PUT" | "PATCH", path: string, body: unknown = {}) =>
  request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  createProject: async (body: CreateProjectRequest) => ProjectSummary.parse(await send("POST", "/projects", body)),
  connectGithub: (id: string, body: ConnectGithubRequest) => send("POST", `/projects/${id}/github`, body),
  editTask: (id: string, taskId: string, body: EditPlanTaskRequest) => send("PATCH", `/projects/${id}/plan/tasks/${taskId}`, body),
  approvePlan: (id: string) => send("POST", `/projects/${id}/plan/approve`),
  askLead: (id: string, note?: string) => send("POST", `/projects/${id}/plan/ask-lead`, note ? { note } : {}),
  task: (id: string, taskId: string, action: "approve" | "request-changes" | "retry" | "resume" | "stop", body?: { note: string } | { runId: string }) =>
    send("POST", `/projects/${id}/tasks/${taskId}/${action}`, body),
  reassign: (id: string, taskId: string, body: ReassignTaskRequest) => send("POST", `/projects/${id}/tasks/${taskId}/reassign`, body),
  saveRoles: (body: SettingsRoles) => send("PUT", "/settings/roles", body),
  saveConcurrency: (body: CliConcurrency) => send("PUT", "/settings/concurrency", body),
  saveRule: (layer: RuleParams["layer"], content: string) => send("PUT", `/settings/rules/${layer}`, { content }),
};

// shortcut: every change refetches whatever is on screen; use a keyed cache if projects get large.
const mounted = new Set<() => void>();
export const refresh = () => mounted.forEach((load) => load());

const get = async <T,>(schema: Schema<T>, path: string, signal: AbortSignal) => schema.parse(await request(path, { signal }));

/** `fetchData` must keep its identity between renders; a new one means new data. */
function useLoad<T>(fetchData: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: ApiError }>({});
  useEffect(() => {
    let current: AbortController | undefined;
    const load = () => {
      current?.abort();
      const mine = (current = new AbortController());
      fetchData(mine.signal).then(
        (data) => { if (!mine.signal.aborted) setState({ data }); },
        // Keep the last good data on screen when a refetch fails.
        (e: unknown) => {
          if (!mine.signal.aborted) setState((s) => ({ ...s, error: e instanceof ApiError ? e : new ApiError("Server trả dữ liệu không đúng định dạng.") }));
        },
      );
    };
    load();
    mounted.add(load);
    window.addEventListener("focus", load);
    return () => { current?.abort(); mounted.delete(load); window.removeEventListener("focus", load); };
  }, [fetchData]);
  return state;
}
const useApi = <T,>(schema: Schema<T>, path: string) => useLoad(useCallback((signal: AbortSignal) => get(schema, path, signal), [schema, path]));

// shortcut: loads every project in full; add an overview endpoint when there are more than a few dozen.
const loadProjects = async (signal: AbortSignal) =>
  Promise.all((await get(ProjectList, "/projects", signal)).map((p) => get(ProjectDetail, `/projects/${p.id}`, signal)));
export const useProjectDetails = () => useLoad(loadProjects);
export const useRuns = () => useApi(RunList, "/runs");
export const useRunEvents = (id: string) => useApi(RunEventList, `/runs/${id}/events`);
export const useStatus = () => useApi(StatusView, "/status");
export const useSettings = () => useApi(SettingsView, "/settings");

/** Project detail that stays live: the server's stream only says "something changed", then we refetch. */
export function useProject(id: string) {
  useEffect(() => {
    const source = new EventSource(`${BASE}/projects/${id}/stream`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let seen = false;
    source.onmessage = (e) => {
      const type = ProjectStreamMessage.parse(JSON.parse(e.data)).type;
      if (type === "heartbeat") return;
      // The first "connected" matches the initial fetch; later ones are reconnects that may have missed updates.
      if (type === "connected" && !seen) { seen = true; return; }
      clearTimeout(timer);
      timer = setTimeout(refresh, 150);
    };
    return () => { clearTimeout(timer); source.close(); };
  }, [id]);
  return useApi(ProjectDetail, `/projects/${id}`);
}

/** Runs one write at a time, keeps its error for display, and refreshes the page data afterwards. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Có lỗi không xác định.");
      return false;
    } finally {
      setBusy(false);
      refresh();
    }
  }, []);
  return { busy, error, run };
}
