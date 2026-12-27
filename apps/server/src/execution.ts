import { appendFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Queue, Worker, createNodeRedisClient } from "bullmq";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import { CliKind } from "@agent-team/shared";
import { nextCli } from "@agent-team/core";
import { cliInstalled, killProcessTree, processIdentity, type AgentRunner } from "@agent-team/adapters";
import type { PoolClient } from "pg";
import { createClient } from "redis";
import { activity, projects, runs, tasks } from "./db/schema.js";
import type { PhaseExecutionPort, Transaction } from "./execution-port.js";
import { ApiError } from "./http.js";
import { nextState, stage, type ProjectsService } from "./projects.js";
import { RunPipeline, type ProjectRow, type RunRow, type StageResult, type TaskRow } from "./run-pipeline.js";
import type { ProjectEvents } from "./project-events.js";
import type { Database } from "./runtime.js";
import type { SettingsService } from "./settings.js";
import { verify } from "./verifier.js";
import { Workspace } from "./workspace.js";

type QueueName = CliKind | "verify";
const queueNames = [...CliKind.options, "verify"] as const;
const phase = { work: "running", verify: "verifying", review: "reviewing" } as const;
const active = ["running", "verifying", "reviewing"] as const;
const schedulable = ["ready", "changes_requested"] as const;

const unavailable = (held: ReadonlySet<CliKind>) =>
  new Set(CliKind.options.filter(cli => held.has(cli) || !cliInstalled(cli)));

export type ExecutionOptions = {
  worktreeRoot: string;
  agyProfileDir?: string;
  workTimeoutMs?: number;
  readTimeoutMs?: number;
  logs: string;
  prefix: string;
  pollMs?: number;
  quotaMs?: number;
  runners?: Readonly<Record<CliKind, AgentRunner>>;
};

export class Execution implements PhaseExecutionPort {
  private readonly queues = new Map<QueueName, Queue>();
  private readonly workers = new Map<QueueName, Worker>();
  private readonly running = new Map<string, { controller: AbortController; done: Promise<void> }>();
  private pipeline!: RunPipeline;
  private db!: Database;
  private bus!: ProjectEvents;
  private settings!: SettingsService;
  private projectsService!: ProjectsService;
  private syncing?: Promise<void>;
  private timer?: NodeJS.Timeout;
  private closing = false;
  private readonly shutdownSignal = new AbortController();
  private redis?: ReturnType<typeof createClient>;
  private lease?: PoolClient;
  private lastError = 0;

  constructor(private readonly options: ExecutionOptions, private readonly redisUrl: string) {}

  async start(db: Database, bus: ProjectEvents, settings: SettingsService, service: ProjectsService) {
    this.db = db;
    this.bus = bus;
    this.settings = settings;
    this.projectsService = service;
    this.pipeline = new RunPipeline(db, settings, bus, new Workspace(this.options.worktreeRoot), this.options.runners,
      { ...this.options, agyProfileDir: this.options.agyProfileDir ?? join(this.options.worktreeRoot, "agy-profile") });
    await mkdir(this.options.logs, { recursive: true });
    const lease = await db.$client.connect();
    try {
      const result = await lease.query("select pg_try_advisory_lock(1462608355, 2) as acquired");
      if (!result.rows[0]?.acquired) throw Error("A Phase B runner is already active for this database");
      this.lease = lease;
    } catch (error) {
      lease.release();
      throw error;
    }
    await this.recover();
    const { concurrency } = await settings.get();
    this.redis = createClient({ url: this.redisUrl, disableOfflineQueue: true, socket: { connectTimeout: 2000 } });
    this.redis.on("error", error => this.reportError("Redis", error));
    const startup = setTimeout(() => { if (this.redis?.isOpen && !this.redis.isReady) this.redis.destroy(); }, 6000);
    try {
      await this.redis.connect();
    } finally {
      clearTimeout(startup);
    }
    const connection = createNodeRedisClient(this.redis);
    for (const name of queueNames) {
      const queueName = name === "verify" ? name : "run-" + name;
      const prefix = this.options.prefix;
      const queue = new Queue(queueName, {
        prefix, connection,
        defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
      });
      const worker = new Worker(queueName, job => this.process(job.id!), {
        prefix, connection, concurrency: name === "verify" ? 2 : name === "agy" ? 1 : concurrency[name],
      });
      queue.on("error", error => this.reportError(name, error));
      worker.on("error", error => this.reportError(name, error));
      worker.on("failed", (_job, error) => this.reportError(name, error));
      this.queues.set(name, queue);
      this.workers.set(name, worker);
    }
    this.timer = setInterval(() => this.kick(), this.options.pollMs ?? 1000);
    this.timer.unref();
    this.kick();
  }

  async onModuleDestroy() {
    if (this.closing) return;
    this.closing = true;
    clearInterval(this.timer);
    this.shutdownSignal.abort();
    for (const { controller } of this.running.values()) controller.abort();
    try {
      await Promise.all([...this.workers.values()].map(worker => worker.close()));
      await this.syncing;
      await Promise.all([...this.queues.values()].map(queue => queue.close()));
      if (this.lease) await this.recover();
    } finally {
      if (this.redis?.isOpen) this.redis.destroy();
      if (this.lease) this.lease.release(true);
    }
  }

  async askLead(projectId: string, tx?: Transaction): Promise<void> {
    if (!tx) return this.db.transaction(db => this.askLead(projectId, db));
    const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for("update");
    if (project?.phase !== "planning") throw new ApiError(409, "CONFLICT", "Dự án hiện không chờ kế hoạch.");
    const [current] = await tx.select({ id: runs.id }).from(runs)
      .where(and(eq(runs.projectId, projectId), eq(runs.kind, "lead"), inArray(runs.status, ["queued", "running"]))).limit(1);
    if (current) throw new ApiError(409, "CONFLICT", "Lead đang lập kế hoạch. Hãy đợi lượt chạy hiện tại kết thúc.");
    await tx.insert(runs).values({ projectId, cli: project.leadCli, kind: "lead" });
  }

  async tasksReady(_projectId: string) {
    this.kick();
  }

  async taskResumed(projectId: string, taskId: string) {
    await this.db.update(runs).set({ resumeAt: null }).where(and(eq(runs.projectId, projectId), eq(runs.taskId, taskId), eq(runs.status, "paused")));
    this.kick();
  }

  async runStopped(_projectId: string, _taskId: string, runId: string) {
    const job = this.running.get(runId);
    job?.controller.abort();
    await job?.done;
    this.kick();
  }

  async merge(project: ProjectRow, task: TaskRow) {
    if (!task.candidateSha) throw new ApiError(409, "CONFLICT", "Tác vụ chưa có commit đã được kiểm tra.");
    const { path } = await this.pipeline.workspace.open(project, task);
    try {
      return await this.pipeline.workspace.merge(project, task, task.candidateSha, async () =>
        (await verify(path, { signal: this.shutdownSignal.signal })).ok);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      console.error("Merge failed", error);
      throw new ApiError(409, "CONFLICT", "Không thể hợp nhất. Hãy kiểm tra worktree và trạng thái nhánh gốc.");
    }
  }

  async merged(project: ProjectRow, task: TaskRow) {
    try {
      await this.pipeline.workspace.remove(project, task);
    } catch (error) {
      console.error("Cannot remove merged worktree", error);
      await this.db.insert(activity).values({ projectId: project.id, taskId: task.id, tone: "amber",
        text: "Đã hợp nhất. Git chưa dọn được worktree của tác vụ." });
    }
  }

  private kick() {
    if (this.closing || this.syncing) return;
    this.syncing = this.sync().catch(error => this.reportError("reconciliation", error))
      .finally(() => { this.syncing = undefined; });
  }

  private reportError(source: string, error: Error) {
    if (Date.now() - this.lastError < 5000) return;
    this.lastError = Date.now();
    console.error("Execution error", source, error.message);
  }

  private async sync() {
    const [settings, due, openProjects] = await Promise.all([
      this.settings.get(),
      this.db.select().from(runs).where(and(eq(runs.status, "paused"), lte(runs.resumeAt, new Date()))),
      this.db.select({ id: projects.id, phase: projects.phase }).from(projects).where(inArray(projects.phase, ["planning", "running"])),
    ]);
    for (const run of due) await this.resumeQuota(run);
    const quotas = await this.db.select({ cli: runs.cli }).from(runs).where(and(eq(runs.status, "paused"), isNotNull(runs.resumeAt)));
    const held = new Set(quotas.map(row => row.cli));
    for (const { id, phase } of openProjects) await (phase === "planning" ? this.scheduleLead(id, held) : this.schedule(id, held));
    const queued = await this.db.select().from(runs).where(and(eq(runs.status, "queued"), isNotNull(runs.projectId)));
    await Promise.all(CliKind.options.map(async cli => {
      this.workers.get(cli)!.concurrency = cli === "agy" ? 1 : settings.concurrency[cli];
      const queue = this.queues.get(cli)!;
      const paused = await queue.isPaused();
      if (held.has(cli) && !paused) await queue.pause();
      if (!held.has(cli) && paused) await queue.resume();
    }));
    await Promise.all(queued.map(run => this.queue(run)!.add(run.kind, null, { jobId: run.id })));
  }

  private queue(run: RunRow) {
    return this.queues.get(run.kind === "verify" ? "verify" : run.cli);
  }

  /** Restarts a Lead stopped by quota: on another CLI right away, or on its own once the wait is over. */
  private async scheduleLead(projectId: string, held: ReadonlySet<CliKind>) {
    const changed = await this.db.transaction(async tx => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for("update");
      if (project?.phase !== "planning") return false;
      const [last] = await tx.select().from(runs).where(and(eq(runs.projectId, projectId), eq(runs.kind, "lead")))
        .orderBy(desc(runs.createdAt), desc(runs.id)).limit(1);
      if (last?.status !== "paused" && !(last?.status === "queued" && held.has(last.cli))) return false;
      const cli = held.has(project.leadCli)
        ? nextCli({ kind: "work", cli: project.leadCli, reviewer: project.leadCli, workers: [], unavailable: unavailable(held) })
        : project.leadCli;
      if (!cli) return false;
      if (last.status === "queued") await tx.delete(runs).where(eq(runs.id, last.id));
      await tx.update(projects).set({ leadCli: cli }).where(eq(projects.id, projectId));
      await tx.insert(runs).values({ projectId, cli, kind: "lead" });
      await tx.insert(activity).values({ projectId, tone: "blue", text: cli === project.leadCli
        ? `${cli} lập lại kế hoạch sau thời gian chờ hạn mức.`
        : `${project.leadCli} đã hết hạn mức. Đã bàn giao việc lập kế hoạch cho ${cli}.` });
      return true;
    });
    if (changed) this.publish(projectId);
  }

  /** Moves the task's current stage off a CLI that is out of quota. Returns undefined when nobody can take over. */
  private async handOver(tx: Transaction, task: TaskRow, held: ReadonlySet<CliKind>) {
    const kind = stage(task);
    if (!kind || !held.has(kind === "review" ? task.reviewer : task.cli)) return;
    const worked = await tx.selectDistinct({ cli: runs.cli }).from(runs)
      .where(and(eq(runs.taskId, task.id), eq(runs.kind, "work"), isNotNull(runs.startedAt)));
    const cli = nextCli({ kind, cli: task.cli, reviewer: task.reviewer, workers: worked.map(run => run.cli),
      unavailable: unavailable(held) });
    if (!cli) return;
    await tx.delete(runs).where(and(eq(runs.taskId, task.id), eq(runs.status, "queued")));
    const [updated] = await tx.update(tasks).set({
      ...(kind === "review" ? { reviewer: cli } : { cli }),
      ...(task.status === "paused" && { ...nextState(task, "resume"), note: null }),
    }).where(eq(tasks.id, task.id)).returning();
    await tx.insert(activity).values({ projectId: task.projectId, taskId: task.id, tone: "amber",
      text: `${kind === "review" ? task.reviewer : task.cli} đã hết hạn mức. Đã bàn giao phần ${kind === "review" ? "đánh giá" : "thực hiện"} cho ${cli}.` });
    return updated;
  }

  private async schedule(projectId: string, held: ReadonlySet<CliKind>) {
    const changed = await this.db.transaction(async tx => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for("update");
      if (project?.phase !== "running") return [];
      const members = await tx.select().from(tasks)
        .where(and(eq(tasks.projectId, projectId), inArray(tasks.status, [...active, ...schedulable, "paused"])))
        .orderBy(asc(tasks.createdAt), asc(tasks.specId));
      const pending = await tx.select({ taskId: runs.taskId, status: runs.status }).from(runs)
        .where(and(eq(runs.projectId, projectId), inArray(runs.status, ["queued", "running"])));
      const pendingRuns = new Map(pending.map(run => [run.taskId, run.status]));
      let occupied = members.filter(member => pendingRuns.has(member.id) || member.status === "paused").length;
      const changed: string[] = [];
      const starting = members.filter(member => member.status === "ready" || member.status === "changes_requested");
      const continuing = members.filter(member => member.status !== "ready" && member.status !== "changes_requested");
      for (const member of [...continuing, ...starting]) {
        if (pendingRuns.get(member.id) === "running") continue;
        // Queued and paused tasks already hold a slot, so handing them over takes no extra one.
        const counted = pendingRuns.has(member.id) || member.status === "paused";
        if (!counted && occupied >= project.limits.maxParallelTasks) continue;
        const handedOver = await this.handOver(tx, member, held);
        if (handedOver) changed.push(member.id);
        else if (counted) continue;
        let task = handedOver ?? member;
        if (task.status === "ready" || task.status === "changes_requested") {
          const [started] = await tx.update(tasks).set(nextState(task, "start")).where(eq(tasks.id, task.id)).returning();
          task = started!;
          changed.push(task.id);
          if (task.status === "failed") continue;
        }
        if (!counted) occupied++;
        const kind = task.status === "running" ? "work" : task.status === "verifying" ? "verify" : "review";
        await tx.insert(runs).values({ projectId, taskId: task.id, kind,
          cli: kind === "review" ? task.reviewer : task.cli, attempt: task.attempts });
      }
      return changed;
    });
    for (const taskId of changed) this.bus.publish({ type: "task.updated", projectId, taskId });
  }

  private async resumeQuota(run: RunRow) {
    if (!run.projectId) return;
    const changed = await this.db.transaction(async tx => {
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, run.projectId!)).for("update");
      const [cleared] = await tx.update(runs).set({ resumeAt: null })
        .where(and(eq(runs.id, run.id), lte(runs.resumeAt, new Date()))).returning();
      if (!cleared?.taskId) return;
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, cleared.taskId));
      // After a handover the task waits for another CLI; this run only releases its own queue.
      if (task?.status !== "paused" || (stage(task) === "review" ? task.reviewer : task.cli) !== run.cli) return;
      await tx.update(tasks).set(nextState(task, "resume")).where(eq(tasks.id, task.id));
      await tx.insert(activity).values({ projectId: run.projectId!, taskId: task.id, tone: "blue",
        text: "Đã lên lịch chạy lại sau thời gian chờ hạn mức CLI." });
      return task.id;
    });
    if (changed) this.bus.publish({ type: "task.updated", projectId: run.projectId, taskId: changed });
  }

  private async recover() {
    const orphaned = await this.db.select().from(runs).where(and(eq(runs.status, "running"), isNotNull(runs.projectId)));
    for (const run of orphaned) {
      const log = join(this.options.logs, run.id + ".ndjson");
      if (run.pid && run.logPath === log) {
        const source = await readFile(log + ".pid", "utf8").catch(() => "");
        const actual = await processIdentity(run.pid);
        if (actual && source === JSON.stringify({ pid: run.pid, started: actual }) && !killProcessTree(run.pid)) {
          throw Error("Cannot stop the recorded orphan process " + run.id);
        }
      }
      await this.db.transaction(async tx => {
        await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, run.projectId!)).for("update");
        const [closed] = await tx.update(runs).set({ status: "failed", errorKind: "interrupted", finishedAt: new Date() })
          .where(and(eq(runs.id, run.id), eq(runs.status, "running"))).returning();
        if (!closed) return;
        if (run.taskId && run.kind !== "lead") {
          const [task] = await tx.select().from(tasks).where(eq(tasks.id, run.taskId));
          if (task?.status === phase[run.kind]) {
            await tx.update(tasks).set(nextState(task, "recover")).where(eq(tasks.id, task.id));
          }
        }
        await tx.insert(activity).values({ projectId: run.projectId!, taskId: run.taskId, tone: "amber",
          text: run.kind === "lead" ? "Lượt lập kế hoạch bị gián đoạn. Bạn có thể yêu cầu Lead lập lại kế hoạch." :
            "Đã khôi phục tác vụ bị gián đoạn. Worktree được giữ lại." });
      });
    }
  }

  private async process(runId: string) {
    if (this.closing || this.running.has(runId)) return;
    const controller = new AbortController();
    const done = this.run(runId, controller.signal).finally(() => this.running.delete(runId));
    this.running.set(runId, { controller, done });
    await done;
  }

  private async run(runId: string, signal: AbortSignal) {
    const [queued] = await this.db.select().from(runs).where(eq(runs.id, runId));
    if (!queued?.projectId || queued.status !== "queued" || this.closing) return;
    const { project, task, run } = await this.db.transaction(async tx => {
      const [project] = await tx.select().from(projects).where(eq(projects.id, queued.projectId!)).for("update");
      const [task] = queued.taskId ? await tx.select().from(tasks).where(eq(tasks.id, queued.taskId)) : [];
      if (!project || (queued.kind === "lead" ? project.phase !== "planning" : task?.status !== phase[queued.kind])) {
        await tx.update(runs).set({ status: "failed", errorKind: "stale", finishedAt: new Date() })
          .where(and(eq(runs.id, runId), eq(runs.status, "queued")));
        return {};
      }
      // The queue may have been resumed from a stale read; leave the run queued so sync() can hand it over.
      const [held] = queued.kind === "verify" ? [] : await tx.select({ id: runs.id }).from(runs)
        .where(and(eq(runs.cli, queued.cli), eq(runs.status, "paused"), isNotNull(runs.resumeAt))).limit(1);
      if (held) return {};
      const [run] = await tx.update(runs).set({ status: "running", startedAt: new Date(), logPath: join(this.options.logs, runId + ".ndjson") })
        .where(and(eq(runs.id, runId), eq(runs.status, "queued"))).returning();
      return { project, task, run };
    });
    if (!project || !run || this.closing || signal.aborted) return;
    this.publish(project.id, task?.id);
    let result: StageResult;
    try {
      appendFileSync(run.logPath!, "");
      result = await this.pipeline.execute(run, project, task, signal);
      if (result.plan && !signal.aborted) {
        await this.projectsService.submitPlan(project.id, result.plan);
      }
    } catch (error) {
      console.error("Execution stage failed", run.id, error);
      result = { exitCode: null, errorKind: "process", event: "fail",
        note: "Lượt chạy gặp lỗi khi chuẩn bị hoặc xử lý kết quả. Xem log để biết chi tiết." };
      try { appendFileSync(run.logPath! + ".stderr", "\n" + String(error) + "\n"); } catch { /* Database still records the failure. */ }
    }
    if (this.closing) return;
    const quota = result.errorKind === "quota";
    await this.db.transaction(async tx => {
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, project.id)).for("update");
      const [closed] = await tx.update(runs).set({ status: quota ? "paused" : result.errorKind ? "failed" : "succeeded",
        exitCode: result.exitCode, errorKind: result.errorKind ?? null, finishedAt: new Date(),
        resumeAt: quota ? new Date(Date.now() + (this.options.quotaMs ?? 15 * 60_000)) : null,
      }).where(and(eq(runs.id, run.id), eq(runs.status, "running"))).returning();
      if (!closed) return;
      if (task && result.event && run.kind !== "lead") {
        const [current] = await tx.select().from(tasks).where(eq(tasks.id, task.id));
        if (current?.status !== phase[run.kind]) return;
        if (run.kind === "review" && (result.errorKind === "process" || result.errorKind === "timeout")) {
          const [previous] = await tx.select().from(runs)
            .where(and(eq(runs.taskId, task.id), ne(runs.id, run.id), ne(runs.status, "paused"),
              or(isNull(runs.errorKind), ne(runs.errorKind, "interrupted"))))
            .orderBy(desc(runs.createdAt), desc(runs.id)).limit(1);
          if (previous?.kind !== "review" || (previous.errorKind !== "process" && previous.errorKind !== "timeout")) {
            const note = result.note + " Đã lên lịch thử lại bước đánh giá.";
            await tx.insert(runs).values({ projectId: project.id, taskId: task.id, kind: "review", cli: run.cli, attempt: run.attempt });
            await tx.update(tasks).set({ note }).where(eq(tasks.id, task.id));
            await tx.insert(activity).values({ projectId: project.id, taskId: task.id, text: note, tone: "amber" });
            return;
          }
        }
        const state = nextState(current, result.event);
        const note = state.status === "failed" && (result.event === "verify_failed" || result.event === "request_changes")
          ? "Đã hết số lần thử. " + result.note : result.note;
        await tx.update(tasks).set({ ...state, ...result.task, note }).where(eq(tasks.id, task.id));
      }
      await tx.insert(activity).values({ projectId: project.id, taskId: task?.id,
        text: quota && !task ? result.note + " Lead sẽ tự chạy lại khi có CLI phù hợp." : result.note,
        tone: quota || result.event === "request_changes" ? "amber" : result.errorKind ? "red" : "green" });
    });
    if (quota) await this.queue(run)?.pause();
    this.publish(project.id, task?.id);
    this.kick();
  }

  private publish(projectId: string, taskId?: string) {
    this.bus.publish(taskId ? { type: "task.updated", projectId, taskId } : { type: "project.updated", projectId });
  }
}
