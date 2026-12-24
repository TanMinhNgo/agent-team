import { getTableConfig } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";
import { CliKind, RunStatus, TaskStatus } from "@agent-team/shared";
import { cliKind, events, runStatus, taskDeps, tasks, taskStatus } from "./schema.js";

it("keeps SQL enums aligned with the shared contract", () => {
  expect(taskStatus.enumValues).toEqual(TaskStatus.options);
  expect(cliKind.enumValues).toEqual(CliKind.options);
  expect(runStatus.enumValues).toEqual(RunStatus.options);
});
it("indexes task selection and chronological run history", () => {
  const columns = (table: typeof tasks | typeof events) =>
    getTableConfig(table).indexes.map(index => index.config.columns.map(c => "name" in c ? c.name : null));
  expect(columns(tasks)).toContainEqual(["status", "project_id"]);
  expect(columns(events)).toContainEqual(["run_id", "ts"]);
});
it("scopes both dependency endpoints to one project and guards self references", () => {
  const config = getTableConfig(taskDeps);
  expect(config.checks.map(c => c.name)).toContain("no_self_dependency");
  expect(config.foreignKeys.map(fk => fk.reference().columns.map(c => c.name))).toEqual([
    ["project_id", "task_id"], ["project_id", "depends_on_id"],
  ]);
});
