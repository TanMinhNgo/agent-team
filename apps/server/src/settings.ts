import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { and, count, eq, inArray, isNotNull, or } from "drizzle-orm";
import { createClient } from "redis";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CliConcurrency, CliKind, RuleContent, SettingsRoles, SettingsView, type RuleParams, type StatusView } from "@agent-team/shared";
import { runs } from "./db/schema.js";
import { DB } from "./projects.js";
import type { Database } from "./runtime.js";

export const SETTINGS_DIR = Symbol("SettingsDirectory");
export const REDIS_URL = Symbol("RedisUrl");

async function readOptional(path: string) {
  return readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

async function atomicWrite(dir: string, file: string, content: string) {
  await mkdir(dir, { recursive: true });
  const temp = join(dir, "." + file + "." + randomUUID() + ".tmp");
  try {
    await writeFile(temp, content, { encoding: "utf8", flag: "wx" });
    await rename(temp, join(dir, file));
  } finally {
    await rm(temp, { force: true });
  }
}

@Injectable()
export class SettingsService {
  constructor(
    @Inject(SETTINGS_DIR) private readonly dir: string,
    @Inject(DB) private readonly db: Database,
    @Inject(REDIS_URL) private readonly redisUrl: string,
  ) {}

  private async concurrency() {
    const yaml = await readOptional(join(this.dir, "concurrency.yaml"));
    return CliConcurrency.parse(yaml === undefined ? { claude: 2, codex: 2, cursor: 1, agy: 1 } : parseYaml(yaml));
  }

  async get() {
    const dir = join(this.dir, "rules");
    const [yaml, concurrency, global, role, project] = await Promise.all([
      readFile(join(this.dir, "roles.yaml"), "utf8"), this.concurrency(),
      ...(["global.md", "role.md", "project.md"] as const).map(file => readOptional(join(dir, file))),
    ]);
    const roles = SettingsRoles.parse(parseYaml(yaml));
    return SettingsView.parse({
      ...roles, concurrency, rules: { global: global ?? "", role: role ?? "", project: project ?? "" },
    });
  }

  async setRoles(input: SettingsRoles) {
    await atomicWrite(this.dir, "roles.yaml", stringifyYaml(input));
    return input;
  }

  async setConcurrency(input: CliConcurrency) {
    await atomicWrite(this.dir, "concurrency.yaml", stringifyYaml(input));
    return input;
  }

  async setRule(layer: RuleParams["layer"], input: RuleContent) {
    await atomicWrite(join(this.dir, "rules"), layer + ".md", input.content);
    return input;
  }

  private async redisHealth(): Promise<StatusView["redis"]> {
    const client = createClient({ url: this.redisUrl, socket: { connectTimeout: 1200, reconnectStrategy: false } });
    client.on("error", () => {});
    const timer = setTimeout(() => { if (client.isOpen) client.destroy(); }, 1500);
    try {
      await client.connect();
      return await client.ping() === "PONG" ? "up" : "down";
    } catch {
      return "down";
    } finally {
      clearTimeout(timer);
      if (client.isOpen) client.destroy();
    }
  }

  async status(): Promise<StatusView> {
    const [counts, redis, concurrency] = await Promise.all([
      this.db.select({ cli: runs.cli, kind: runs.kind, status: runs.status, total: count() }).from(runs)
        // A paused run keeps its status as history; only one with a resume time still holds its CLI.
        .where(or(inArray(runs.status, ["queued", "running"]), and(eq(runs.status, "paused"), isNotNull(runs.resumeAt)))).groupBy(runs.cli, runs.kind, runs.status)
        .catch(() => null),
      this.redisHealth(), this.concurrency(),
    ]);
    const queues: StatusView["queues"] = [...CliKind.options, "verify" as const].map(cli => {
      const matching = counts?.filter(row => cli === "verify" ? row.kind === "verify" : row.kind !== "verify" && row.cli === cli) ?? [];
      const total = (status: "running" | "queued" | "paused") =>
        matching.filter(row => row.status === status).reduce((sum, row) => sum + row.total, 0);
      return { cli, capacity: cli === "verify" ? 2 : cli === "agy" ? 1 : concurrency[cli], running: total("running"),
        waiting: total("queued"), paused: total("paused") };
    });
    return { postgres: counts ? "up" : "down", redis, queues };
  }
}
