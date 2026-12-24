import { Inject, Injectable } from "@nestjs/common";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import {
  Plan, SubmitPlanRequest, TaskStatus,
  type ActivityItem, type CreateProjectRequest, type EditPlanTaskRequest, type ProjectDetail,
  type ProjectPlan, type ProjectSummary, type RunEventView, type RunView, type TaskView,
} from "@agent-team/shared";
import { findCycle, getReadyTasks, transition, type TaskEvent } from "@agent-team/core";
import { activity, approvals, events, projects, runs, taskDeps, tasks } from "./db/schema.js";
import { PHASE_EXECUTION, type PhaseExecutionPort } from "./execution-port.js";
import { ApiError } from "./http.js";
import { ProjectEvents } from "./project-events.js";
import { repoPath } from "./repo-path.js";
import type { Database } from "./runtime.js";

export const DB = Symbol("Database");
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ProjectRow = typeof projects.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;
type Action = "approve" | "request_changes" | "retry" | "resume" | "stop";

const notFound = (name: string) => new ApiError(404, "NOT_FOUND", name + " not found");
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
const invalidPlan = (message: string) => new ApiError(422, "INVALID_PLAN", message);

function nextState(task: TaskRow, event: TaskEvent) {
  try {
    const state = transition({
      status: task.status, attempts: task.attempts, maxAttempts: task.maxAttempts,
      pausedFrom: task.pausedFrom === "running" || task.pausedFrom === "reviewing" ? task.pausedFrom : undefined,
    }, event);
    return { ...state, pausedFrom: state.pausedFrom ?? null };
  } catch {
    throw conflict("Task action is unavailable in its current state");
  }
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
    if (!row) throw notFound("Project");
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
    if (!Plan.safeParse(plan).success) throw invalidPlan("Plan contains invalid task IDs or dependencies");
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
          acceptanceCriteria, note, branch, mergedSha, evidence } = task;
        const runViews: RunView[] = runRows.filter(({ run }) => run.taskId === id).map(({ run }) => ({
          id: run.id, cli: run.cli, kind: run.kind, attempt: run.attempt, status: run.status,
          startedAt: run.createdAt.toISOString(), finishedAt: run.finishedAt?.toISOString() ?? null,
          sessionId: run.sessionId, exitCode: run.exitCode, errorKind: run.errorKind,
        }));
        const eventViews: RunEventView[] = eventRows.filter(row => row.taskId === id).map(({ event }) => ({
          id: event.id, runId: event.runId, ts: event.ts.toISOString(), payload: event.payload as RunEventView["payload"],
        }));
        return {
          id, specId, title, goal, role, cli, reviewer, status, attempts, maxAttempts, acceptanceCriteria,
          dependsOn: deps.filter(dep => dep.taskId === id).map(dep => dep.dependsOnId),
          note, branch, mergedSha, evidence, runs: runViews, events: eventViews,
        };
      });
      return {
        ...summary(project, totals), leadNotes: project.leadNotes, tasks: views,
        feed: feedRows.map(({ projectId: _, ts, ...item }) => ({ ...item, ts: ts.toISOString() })),
      };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async create(input: CreateProjectRequest) {
    const resolved = await repoPath(input);
    const row = await this.db.transaction(async db => {
      const [project] = await db.insert(projects).values({ ...input, repoPath: resolved }).returning();
      await this.addActivity(db, project!.id, "Project created. Waiting for the Lead plan.");
      return project!;
    });
    await this.execution.askLead(row.id);
    return summary(row, []);
  }

  async plan(id: string) {
    return this.db.transaction(async db => {
      const project = await this.project(db, id);
      const rows = await this.planRows(db, id);
      if (project.phase === "planning" || rows.members.length === 0) throw notFound("Plan");
      return this.projectPlan(project, rows);
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async submitPlan(id: string, plan: SubmitPlanRequest) {
    this.validateStructure(plan);
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "planning") throw conflict("Project is not waiting for a plan");
      const { members } = await this.planRows(db, id);
      if (members.some(task => task.status !== "draft")) throw conflict("Project already has active tasks");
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
      await this.addActivity(db, id, "Lead submitted a plan for approval.");
      return { ...plan, projectId: id, phase: "plan_review" as const };
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    return result;
  }

  async editPlanTask(id: string, taskId: string, patch: EditPlanTaskRequest) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review") throw conflict("Plan is not under review");
      const [task] = await db.select().from(tasks).where(and(eq(tasks.projectId, id), eq(tasks.id, taskId)));
      if (!task) throw notFound("Task");
      if (task.status !== "draft") throw conflict("Task is not a draft");
      if ((patch.cli ?? task.cli) === (patch.reviewer ?? task.reviewer)) {
        throw invalidPlan("A CLI cannot review its own work");
      }
      await db.update(tasks).set(patch).where(eq(tasks.id, taskId));
      await this.addActivity(db, id, "Draft task edited.", "blue", taskId);
      return this.projectPlan(project, await this.planRows(db, id));
    });
    this.bus.publish({ type: "task.updated", projectId: id, taskId });
    return result;
  }

  async askLead(id: string) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review") throw conflict("Plan is not under review");
      const [row] = await db.update(projects).set({ phase: "planning", leadNotes: [] })
        .where(eq(projects.id, id)).returning();
      await this.addActivity(db, id, "Requested a new plan from the Lead.");
      const { members } = await this.planRows(db, id);
      return summary(row!, members.map(task => ({ status: task.status, total: 1 })));
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    await this.execution.askLead(id);
    return result;
  }

  async approvePlan(id: string) {
    const result = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "plan_review") throw conflict("Plan is not under review");
      const rows = await this.planRows(db, id);
      const plan = this.projectPlan(project, rows);
      const validated = SubmitPlanRequest.safeParse({ tasks: plan.tasks, leadNotes: plan.leadNotes });
      if (!validated.success) throw invalidPlan("Plan contains invalid task settings");
      this.validateStructure(plan);
      const cycle = findCycle(rows.members, rows.deps);
      if (cycle) throw invalidPlan("Plan has a dependency cycle");
      const blocked = new Set(rows.deps.map(dep => dep.taskId));
      for (const task of rows.members) {
        await db.update(tasks).set(nextState(task, blocked.has(task.id) ? "approve_blocked" : "approve_plan"))
          .where(eq(tasks.id, task.id));
      }
      const [updated] = await db.update(projects).set({ phase: "running" })
        .where(eq(projects.id, id)).returning();
      await db.insert(approvals).values({ projectId: id, decision: "approve_plan", actor: "local-user" });
      await this.addActivity(db, id, "Plan approved. Tasks are ready or waiting for dependencies.", "green");
      return summary(updated!, [
        { status: "ready", total: rows.members.length - blocked.size }, { status: "blocked", total: blocked.size },
      ]);
    });
    this.bus.publish({ type: "project.updated", projectId: id });
    await this.execution.tasksReady(id);
    return result;
  }

  async act(id: string, taskId: string, action: Action, input: { note?: string; runId?: string } = {}) {
    const changed = await this.db.transaction(async db => {
      const project = await this.project(db, id, true);
      if (project.phase !== "running") throw conflict("Project has not started");
      const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.projectId, id))).for("update");
      if (!task) throw notFound("Task");
      const state = nextState(task, action === "stop" ? "fail" : action);
      if (action === "stop") {
        const [run] = await db.update(runs).set({ status: "failed", finishedAt: new Date(), errorKind: "stopped" })
          .where(and(eq(runs.taskId, taskId), eq(runs.id, input.runId!), inArray(runs.status, ["queued", "running"])))
          .returning({ id: runs.id });
        if (!run) throw conflict("The selected run is no longer active");
      }
      if (action === "resume") {
        const [run] = await db.select({ id: runs.id }).from(runs)
          .where(and(eq(runs.taskId, taskId), eq(runs.status, "paused")))
          .orderBy(desc(runs.createdAt), asc(runs.id)).limit(1);
        if (run) await db.update(runs).set({ status: "running", finishedAt: null, errorKind: null })
          .where(eq(runs.id, run.id));
      }
      const note = action === "request_changes" ? input.note : action === "retry" || action === "resume" ? null : undefined;
      await db.update(tasks).set({ ...state, note }).where(eq(tasks.id, taskId));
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
        approve: "Merge approved.", request_changes: "Changes requested.", retry: "Task reset for retry.",
        resume: "Task resumed.", stop: "Run stopped.",
      };
      const tones = { approve: "green", request_changes: "amber", retry: "blue", resume: "blue", stop: "red" } as const;
      await this.addActivity(db, id, input.note ? messages[action] + " " + input.note : messages[action], tones[action], taskId);
      return others;
    });
    for (const changedTask of [taskId, ...changed]) this.bus.publish({ type: "task.updated", projectId: id, taskId: changedTask });
    if (action === "retry" || action === "approve" || action === "request_changes") await this.execution.tasksReady(id);
    if (action === "resume") await this.execution.taskResumed(id, taskId);
    if (action === "stop") await this.execution.runStopped(id, taskId, input.runId!);
    return (await this.detail(id)).tasks.find(task => task.id === taskId)!;
  }

  async stream(id: string) {
    await this.project(this.db, id);
    return this.bus.stream(id);
  }
}
