import { expect, it } from "vitest";
import { findCycle, getReadyTasks } from "./dag.js";
import type { TaskStatus } from "@agent-team/shared";

const task = (id: string, status: TaskStatus = "ready") => ({ id, status });
const edge = (taskId: string, dependsOnId: string) => ({ taskId, dependsOnId });
const diamond = [edge("b","a"), edge("c","a"), edge("d","b"), edge("d","c")];
it("unlocks a diamond only after every dependency is done", () => {
  const tasks = [task("a","done"), task("b"), task("c","blocked"), task("d","blocked")];
  expect(findCycle(tasks, diamond)).toBeNull();
  expect(getReadyTasks(tasks, diamond)).toEqual(tasks.slice(1,3));
  expect(getReadyTasks([tasks[0]!,task("b","done"),task("c","failed"),tasks[3]!], diamond)).toEqual([]);
  expect(getReadyTasks([tasks[0]!,task("b","done"),task("c","done"),tasks[3]!], diamond)).toEqual([tasks[3]]);
});
it("skips unapproved and active tasks, includes retries", () => {
  const retry = task("c","changes_requested");
  expect(getReadyTasks([task("a","draft"), task("b","running"), retry], [])).toEqual([retry]);
});
it("reports a self cycle and rejects invalid graphs", () => {
  const tasks = [task("a")];
  expect(findCycle(tasks, [edge("a","a")])).toEqual(["a","a"]);
  expect(() => getReadyTasks(tasks, [edge("a","a")])).toThrow(/cycle/i);
  expect(() => getReadyTasks(tasks, [edge("a","x")])).toThrow(/unknown/i);
  expect(() => getReadyTasks(tasks, [edge("x","a")])).toThrow(/unknown/i);
  expect(() => getReadyTasks([...tasks,...tasks], [])).toThrow(/duplicate/i);
});
it("returns a closed cycle without its incoming path, even on deep graphs", () => {
  const tasks = Array.from({ length: 15000 }, (_, i) => task(String(i)));
  const deps = tasks.slice(1).map(({ id }, i) => edge(String(i), id));
  expect(findCycle(tasks, deps)).toBeNull();
  deps.push(edge("14999", "5"));
  expect(findCycle(tasks, deps)).toEqual([...tasks.slice(5).map(t => t.id), "5"]);
});
