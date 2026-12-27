import { Inject, Injectable } from "@nestjs/common";
import { and, asc, count, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import {
  Plan, SubmitPlanRequest, TaskStatus,
  type ActivityItem, type ConnectGithubRequest, type CreateProjectRequest, type EditPlanTaskRequest, type ProjectDetail, type ReassignTaskRequest,
  type ProjectPlan, type ProjectSummary, type RunEventView, type RunSummary, type RunView, type TaskView,
} from "@agent-team/shared";
import { findCycle, getReadyTasks, transition, type TaskEvent } from "@agent-team/core";
import { activity, approvals, events, projects, runs, taskDeps, tasks } from "./db/schema.js";
import { PHASE_EXECUTION, type PhaseExecutionPort } from "./execution-port.js";
import { ApiError } from "./http.js";
import { ProjectEvents } from "./project-events.js";
import { repoPath } from "./repo-path.js";
import { runUsage } from "./run-usage.js";
import type { Database } from "./runtime.js";

export const DB = Symbol("Database");
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ProjectRow = typeof projects.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;
type Action = "approve" | "request_changes" | "retry" | "resume" | "stop";

const notFound = (name: string) => new ApiError(404, "NOT_FOUND", "Không tìm thấy " + name + ".");
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
const invalidPlan = (message: string) => new ApiError(422, "INVALID_PLAN", message);

export function nextState(task: TaskRow, event: TaskEvent) {
  try {
    const state = transition({
      status: task.status, attempts: task.attempts, maxAttempts: task.maxAttempts,
      pausedFrom: task.pausedFrom === "running" || task.pausedFrom === "reviewing" ? task.pausedFrom : undefined,
    }, event);
    return { ...state, pausedFrom: state.pausedFrom ?? null };
  } catch {
    throw conflict("Trạng thái hiện tại của tác vụ không hỗ trợ thao tác này.");
  }
}

/** Which CLI role the task needs next: its worker, its reviewer, or neither while the verifier runs. */
export function stage({ status, pausedFrom }: Pick<TaskRow, "status" | "pausedFrom">) {
  const current = status === "paused" ? pausedFrom : status;
  if (current === "reviewing") return "review";
  return current === "running" || current === "ready" || current === "changes_requested" ? "work" : undefined;
}

function runView(run: typeof runs.$inferSelect) {
  return {
    id: run.id, cli: run.cli, attempt: run.attempt, status: run.status,
    startedAt: (run.startedAt ?? run.createdAt).toISOString(), finishedAt: run.finishedAt?.toISOString() ?? null,
    sessionId: run.sessionId, exitCode: run.exitCode, errorKind: run.errorKind,
  };
}

function summary({ leadNotes: _, createdAt, ...project }: ProjectRow,
  rows: { status: TaskStatus; total: number }[]): ProjectSummary {
  const counts = Object.fromEntries(TaskStatus.options.map(status => [status, 0])) as ProjectSummary["counts"];
  for (const { status, total } of rows) counts[status] += total;
  return { ...project, createdAt: createdAt.toISOString(), counts };
}

@Injectable()
export class ProjectsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ProjectEvents) private readonly bus: ProjectEvents,
    @Inject(PHASE_EXECUTION) private readonly execution: PhaseExecutionPort,
  ) {}

  private async project(db: Database | Tx, id: string, lock = false) {
    const query = db.select().from(projects).where(eq(projects.id, id));
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw notFound("dự án");
    return row;
  }

  private async planRows(db: Database | Tx, id: string) {
    const members = await db.select().from(tasks).where(eq(tasks.projectId, id)).orderBy(asc(tasks.createdAt), asc(tasks.specId));
    const deps = await db.select().from(taskDeps).where(eq(taskDeps.projectId, id));
    return { members, deps };
  }

  private projectPlan(project: ProjectRow, { members, deps }: Awaited<ReturnType<ProjectsService["planRows"]>>): ProjectPlan {
    const specIds = new Map(members.map(task => [task.id, task.specId]));
    return {
      projectId: project.id, phase: project.phase, leadNotes: project.leadNotes,
      tasks: members.map(({ specId, id, title, role, goal, cli, reviewer, acceptanceCriteria, maxAttempts }) => ({
        id: specId, title, role, goal, cli, reviewer, acceptanceCriteria, maxAttempts,
        dependsOn: deps.filter(dep => dep.taskId === id).map(dep => specIds.get(dep.dependsOnId)!),
      })),
    };
  }

  private validateStructure(plan: ProjectPlan | SubmitPlanRequest) {
    if (!Plan.safeParse(plan).success) throw invalidPlan("Kế hoạch có mã tác vụ hoặc quan hệ phụ thuộc không hợp lệ.");
  }

  private addActivity(db: Tx, projectId: string, text: string, tone: ActivityItem["tone"] = "blue",
    taskId: string | null = null) {
    return db.insert(activity).values({ projectId, taskId, text, tone });
  }

  async list(): Promise<ProjectSummary[]> {
    return this.db.transaction(async db => {
      const rows = await db.select().from(projects).orderBy(desc(projects.createdAt), asc(projects.id));
      const totals = await db.select({ projectId: tasks.projectId, status: tasks.status, total: count() })
        .from(tasks).groupBy(tasks.projectId, tasks.status);
      return rows.map(row => summary(row, totals.filter(total => total.projectId === row.id)));
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async detail(id: string): Promise<ProjectDetail> {
    return this.db.transaction(async db => {
      const project = await this.project(db, id);
      const { members, deps } = await this.planRows(db, id);
      const runRows = await db.select({ run: runs }).from(runs).innerJoin(tasks, eq(tasks.id, runs.taskId))
        .where(eq(tasks.projectId, id)).orderBy(desc(runs.createdAt), asc(runs.id));
      const eventRows = await db.select({ event: events, taskId: runs.taskId }).from(events)
        .innerJoin(runs, eq(runs.id, events.runId)).innerJoin(tasks, eq(tasks.id, runs.taskId))
        .where(eq(tasks.projectId, id)).orderBy(desc(events.ts), asc(events.id)).limit(100);
      const feedRows = await db.select().from(activity).where(eq(activity.projectId, id))
        .orderBy(desc(activity.ts), asc(activity.id)).limit(100);
      const totals = members.map(task => ({ status: task.status, total: 1 }));
      const views: TaskView[] = members.map(task => {
        const { id, specId, title, goal, role, cli, reviewer, status, attempts, maxAttempts,
          acceptanceCriteria, note, branch, mergedSha, evidence, prNumber, prUrl, prState, prError } = task;
        const taskRuns = runRows.filter(({ run }) => run.taskId === id);
        const runViews: RunView[] = taskRuns.flatMap(({ run }) =>
          run.kind === "work" || run.kind === "review" ? [{ ...runView(run), kind: run.kind }] : []);
        const verifier = taskRuns.find(({ run }) => run.kind === "verify")?.run;
        const eventViews: RunEventView[] = eventRows.filter(row => row.taskId === id).map(({ event }) => ({
          id: event.id, runId: event.runId, ts: event.ts.toISOString(), payload: event.payload as RunEventView["payload"],
        }));
        return {
          id, specId, title, goal, role, cli, reviewer, status, attempts, maxAttempts, acceptanceCriteria,
          dependsOn: deps.filter(dep => dep.taskId === id).map(dep => dep.dependsOnId),
          note, branch, mergedSha, evidence, prError, pr: prNumber && prUrl && prState ? { number: prNumber, url: prUrl, state: prState } : null,
          runs: runViews, events: eventViews,
          ...(verifier && { verifierRun: runView(verifier) }),
        };
      });
      return {
        ...summary(project, totals), leadNotes: project.leadNotes, tasks: views,
        feed: feedRows.map(({ projectId: _, ts, ...item }) => ({ ...item, ts: ts.toISOString() })),
      };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  /** Every run of every project, newest first. */
  // shortcut: returns the latest 500 runs, add paging when the history outgrows that.
  async runs(): Promise<RunSummary[]> {
    const rows = await this.db.select({
      run: runs, project: { id: projects.id, name: projects.name }, task: { id: tasks.id, specId: tasks.specId, title: tasks.title },
      result: sql<unknown>`(select ${events.payload}->'payload' from ${events} where ${events.runId} = ${runs.id}
        and ${events.payload}->>'type' = 'result' order by ${events.ts} desc limit 1)`,
    }).from(runs).leftJoin(tasks, eq(tasks.id, runs.taskId))
      .innerJoin(projects, sql`${projects.id} = coalesce(${runs.projectId}, ${tasks.projectId})`)
      .orderBy(desc(runs.createdAt), asc(runs.id)).limit(500);
    return rows.map(({ run, project, task, result }) => ({
      ...runView(run), kind: run.kind, projectId: project.id, projectName: project.name, task, usage: runUsage(result),
    }));
  }

  async runEvents(runId: string): Promise<RunEventView[]> {
    const [run] = await this.db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId));
    if (!run) throw notFound("lượt chạy");
    const rows = await this.db.select().from(events).where(eq(events.runId, runId))
      .orderBy(desc(events.ts), asc(events.id)).limit(500);
    return rows.map(event => ({ ...event, ts: event.ts.toISOString(), payload: event.payload as RunEventView["payload"] }));
  }

  async create(input: CreateProjectRequest) {
    const resolved = await repoPath(input);
    const github = input.github && await this.connect({ ...input, repoPath: resolved }, input.github);
    const row = await this.db.transaction(async db => {
      const [project] = await db.insert(projects).values({ ...input, repoPath: resolved, github }).returning();
      await this.addActivity(db, project!.id, "Đã tạo dự án. Đang chờ Lead lập kế hoạch.");
      await this.execution.askLead(project!.id, db);
      return project!;
    });
    return summary(row, []);
  }

  private connect(project: Pick<ProjectRow, "repoPath" | "repoMode" | "baseBranch">, request: ConnectGithubRequest) {
    if (!this.execution.connectGithub) throw conflict("Máy chủ này chưa hỗ trợ kết nối GitHub.");
    return this.execution.connectGithub(project, request);
  }

  async connectGithub(id: string, request: ConnectGithubRequest) {
    await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      const [open] = await db.select({ id: tasks.id }).from(tasks)
        .where(and(eq(tasks.projectId, id), isNotNull(tasks.prNumber), ne(tasks.status, "done"))).limit(1);
      if (open) throw conflict("Dự án còn pull request chưa merge nên chưa thể đổi repo GitHub.");
      const github = await this.connect(project, request);
      await db.update(projects).set({ github }).where(eq(projects.id, id));
      await this.addActivity(db, id, `Đã kết nối GitHub ${github} và đẩy nhánh ${project.baseBranch} lên.`, "green");
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    return this.detail(id);
  }

  async plan(id: string) {
    return this.db.transaction(async db => {
      const project = await this.project(db, id);
      const rows = await this.planRows(db, id);
      if (project.phase === "planning" || rows.members.length === 0) throw notFound("kế hoạch");
      return this.projectPlan(project, rows);
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async submitPlan(id: string, plan: SubmitPlanRequest) {
    this.validateStructure(plan);
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "planning") throw conflict("Dự án hiện không chờ kế hoạch.");
      const { members } = await this.planRows(db, id);
      if (members.some(task => task.status !== "draft")) throw conflict("Dự án đã có tác vụ đang thực thi.");
      if (members.length) {
        await db.update(activity).set({ taskId: null }).where(eq(activity.projectId, id));
        await db.delete(taskDeps).where(eq(taskDeps.projectId, id));
        await db.delete(tasks).where(eq(tasks.projectId, id));
      }
      const inserted = await db.insert(tasks).values(plan.tasks.map(({ id: specId, dependsOn: _, ...task }) => ({
        ...task, projectId: id, specId,
      }))).returning({ id: tasks.id, specId: tasks.specId });
      const ids = new Map(inserted.map(task => [task.specId, task.id]));
      const deps = plan.tasks.flatMap(task => task.dependsOn.map(dep => ({
        projectId: id, taskId: ids.get(task.id)!, dependsOnId: ids.get(dep)!,
      })));
      if (deps.length) await db.insert(taskDeps).values(deps);
      await db.update(projects).set({ phase: "plan_review", leadNotes: plan.leadNotes }).where(eq(projects.id, id));
      await this.addActivity(db, id, "Lead đã gửi kế hoạch để phê duyệt.");
      return { ...plan, projectId: id, phase: "plan_review" as const };
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    return result;
  }

  async editPlanTask(id: string, taskId: string, patch: EditPlanTaskRequest) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review") throw conflict("Kế hoạch hiện không chờ phê duyệt.");
      const [task] = await db.select().from(tasks).where(and(eq(tasks.projectId, id), eq(tasks.id, taskId)));
      if (!task) throw notFound("tác vụ");
      if (task.status !== "draft") throw conflict("Tác vụ không ở trạng thái nháp.");
      if ((patch.cli ?? task.cli) === (patch.reviewer ?? task.reviewer)) {
        throw invalidPlan("CLI thực hiện và CLI đánh giá phải khác nhau.");
      }
      await db.update(tasks).set(patch).where(eq(tasks.id, taskId));
      await this.addActivity(db, id, "Đã cập nhật bản nháp tác vụ.", "blue", taskId);
      return this.projectPlan(project, await this.planRows(db, id));
    });
    this.bus.publish({ type: "task.updated", projectId: id, taskId });
    return result;
  }

  async askLead(id: string, note?: string) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review" && (project.phase !== "planning" || !this.execution.merge)) {
        throw conflict("Hiện không thể yêu cầu Lead lập kế hoạch.");
      }
      const [row] = await db.update(projects).set({ phase: "planning", leadNotes: [] })
        .where(eq(projects.id, id)).returning();
      if (note) await db.insert(approvals).values({ projectId: id, decision: "request_changes", actor: "local-user", note });
      await this.addActivity(db, id, "Đã yêu cầu Lead lập kế hoạch mới." + (note ? " " + note : ""));
      await this.execution.askLead(id, db);
      const { members } = await this.planRows(db, id);
      return summary(row!, members.map(task => ({ status: task.status, total: 1 })));
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    return result;
  }

  async approvePlan(id: string) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review") throw conflict("Kế hoạch hiện không chờ phê duyệt.");
      const rows = await this.planRows(db, id);
      const plan = this.projectPlan(project, rows);
      const validated = SubmitPlanRequest.safeParse({ tasks: plan.tasks, leadNotes: plan.leadNotes });
      if (!validated.success) throw invalidPlan("Kế hoạch có cấu hình tác vụ không hợp lệ.");
      this.validateStructure(plan);
      const cycle = findCycle(rows.members, rows.deps);
      if (cycle) throw invalidPlan("Kế hoạch có vòng phụ thuộc giữa các tác vụ.");
      const blocked = new Set(rows.deps.map(dep => dep.taskId));
      for (const task of rows.members) {
        await db.update(tasks).set(nextState(task, blocked.has(task.id) ? "approve_blocked" : "approve_plan"))
          .where(eq(tasks.id, task.id));
      }
      const [updated] = await db.update(projects).set({ phase: "running" })
        .where(eq(projects.id, id)).returning();
      await db.insert(approvals).values({ projectId: id, decision: "approve_plan", actor: "local-user" });
      await this.addActivity(db, id, "Đã phê duyệt kế hoạch. Các tác vụ sẽ chạy khi đủ điều kiện.", "green");
      return summary(updated!, [
        { status: "ready", total: rows.members.length - blocked.size }, { status: "blocked", total: blocked.size },
      ]);
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    await this.execution.tasksReady(id);
    return result;
  }

  async act(id: string, taskId: string, action: Action, input: { note?: string; runId?: string } = {}) {
    let merged: { project: ProjectRow; task: TaskRow } | undefined;
    const changed = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "running") throw conflict("Dự án chưa bắt đầu.");
      const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.projectId, id))).for("update");
      if (!task) throw notFound("tác vụ");
      let event: TaskEvent = action === "stop" ? "fail" : action;
      if (action === "retry" && task.status === "failed" && task.candidateSha) {
        const [last] = await db.select().from(runs).where(eq(runs.taskId, taskId))
          .orderBy(desc(runs.createdAt), desc(runs.id)).limit(1);
        if (last?.kind === "review" && last.status === "failed" && last.attempt === task.attempts &&
          (last.errorKind === "process" || last.errorKind === "timeout")) event = "retry_review";
      }
      const state = nextState(task, event);
      const landed = action === "approve" && this.execution.merge ? await this.execution.merge(project, task) : undefined;
      if (action === "stop") {
        const [run] = await db.update(runs).set({ status: "failed", finishedAt: new Date(), errorKind: "stopped" })
          .where(and(eq(runs.taskId, taskId), eq(runs.id, input.runId!), inArray(runs.status, ["queued", "running"])))
          .returning({ id: runs.id });
        if (!run) throw conflict("Lượt chạy đã chọn đã kết thúc.");
      }
      if (action === "resume" && !this.execution.merge) {
        const [run] = await db.select({ id: runs.id }).from(runs)
          .where(and(eq(runs.taskId, taskId), eq(runs.status, "paused")))
          .orderBy(desc(runs.createdAt), asc(runs.id)).limit(1);
        if (run) await db.update(runs).set({ status: "running", finishedAt: null, errorKind: null })
          .where(eq(runs.id, run.id));
      }
      const note = action === "request_changes" ? input.note : action === "retry" ? null : undefined;
      await db.update(tasks).set({ ...state, note, ...landed }).where(eq(tasks.id, taskId));
      if (action === "approve" || action === "request_changes") {
        await db.insert(approvals).values({ projectId: id, taskId, decision: action, actor: "local-user", note });
      }
      const others: string[] = [];
      if (action === "approve") {
        const { members, deps } = await this.planRows(db, id);
        for (const ready of getReadyTasks(members, deps).filter(member => member.status === "blocked")) {
          await db.update(tasks).set(nextState(ready, "unblock")).where(eq(tasks.id, ready.id));
          others.push(ready.id);
        }
      }
      const messages = {
        approve: "Đã phê duyệt hợp nhất.", request_changes: "Đã yêu cầu chỉnh sửa.",
        retry: event === "retry_review" ? "Đã yêu cầu đánh giá lại commit đã qua kiểm tra." : "Đã đặt lại tác vụ để thử lại.",
        resume: "Đã tiếp tục tác vụ.", stop: "Đã dừng lượt chạy.",
      };
      const tones = { approve: "green", request_changes: "amber", retry: "blue", resume: "blue", stop: "red" } as const;
      await this.addActivity(db, id, input.note ? messages[action] + " " + input.note : messages[action], tones[action], taskId);
      if (landed) merged = { project, task };
      return others;
    });
    if (merged) await this.execution.merged?.(merged.project, merged.task);
    for (const changedTask of [taskId, ...changed]) this.bus.publish({ type: "task.updated", projectId: id, taskId: changedTask });
    if (action === "retry" || action === "approve" || action === "request_changes") await this.execution.tasksReady(id);
    if (action === "resume") await this.execution.taskResumed(id, taskId);
    if (action === "stop") await this.execution.runStopped(id, taskId, input.runId!);
    return (await this.detail(id)).tasks.find(task => task.id === taskId)!;
  }

  async reassign(id: string, taskId: string, { cli, reviewer }: ReassignTaskRequest) {
    await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "running") throw conflict("Dự án chưa bắt đầu.");
      const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.projectId, id))).for("update");
      if (!task) throw notFound("tác vụ");
      if (task.status === "done") throw conflict("Tác vụ đã được hợp nhất.");
      if (task.cli === cli && task.reviewer === reviewer) return;
      const started = await db.select({ cli: runs.cli, kind: runs.kind, status: runs.status }).from(runs)
        .where(and(eq(runs.taskId, taskId), ne(runs.kind, "verify"), isNotNull(runs.startedAt)));
      if (started.some(run => run.status === "running")) throw conflict("Hãy dừng lượt chạy hiện tại trước khi đổi CLI.");
      if (started.some(run => run.kind === "work" && run.cli === reviewer)) {
        throw conflict(reviewer + " đã từng làm tác vụ này nên không thể đánh giá. Hãy chọn CLI khác.");
      }
      const kind = stage(task);
      const moved = kind === "review" ? task.reviewer !== reviewer : kind === "work" && task.cli !== cli;
      if (moved) await db.delete(runs).where(and(eq(runs.taskId, taskId), eq(runs.status, "queued")));
      await db.update(tasks).set({ cli, reviewer,
        ...(moved && task.status === "paused" && { ...nextState(task, "resume"), note: null }),
      }).where(eq(tasks.id, taskId));
      await this.addActivity(db, id, `Đã đổi CLI: ${cli} thực hiện, ${reviewer} đánh giá.`, "blue", taskId);
    });
    this.bus.publish({ type: "task.updated", projectId: id, taskId });
    await this.execution.tasksReady(id);
    return (await this.detail(id)).tasks.find(task => task.id === taskId)!;
  }

  async stream(id: string) {
    await this.project(this.db, id);
    return this.bus.stream(id);
  }
}
