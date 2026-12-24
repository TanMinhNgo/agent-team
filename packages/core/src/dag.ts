import type { TaskStatus } from "@agent-team/shared";

export interface Dependency { taskId: string; dependsOnId: string }
interface Vertex { id: string }

export function findCycle(tasks: readonly Vertex[], deps: readonly Dependency[]): string[] | null {
  const graph = new Map<string, string[]>();
  for (const { id } of tasks) {
    if (graph.has(id)) throw new Error("Duplicate task: " + id);
    graph.set(id, []);
  }
  for (const { taskId, dependsOnId } of deps) {
    if (!graph.has(taskId) || !graph.has(dependsOnId)) {
      throw new Error(`Unknown endpoint: ${taskId} -> ${dependsOnId}`);
    }
    graph.get(taskId)!.push(dependsOnId);
  }

  // Iterative DFS keeps deep plans off the call stack.
  const visited = new Set<string>();
  const active = new Map<string, number>();
  for (const root of graph.keys()) {
    if (visited.has(root)) continue;
    const stack = [{ id: root, index: 0 }];
    active.set(root, 0);
    while (stack.length) {
      const frame = stack.at(-1)!;
      const next = graph.get(frame.id)![frame.index++];
      if (next === undefined) {
        active.delete(frame.id);
        visited.add(frame.id);
        stack.pop();
      } else if (active.has(next)) {
        return [...stack.slice(active.get(next)).map(f => f.id), next];
      } else if (!visited.has(next)) {
        active.set(next, stack.length);
        stack.push({ id: next, index: 0 });
      }
    }
  }
  return null;
}

export function getReadyTasks<T extends Vertex & { status: TaskStatus }>(
  tasks: readonly T[], deps: readonly Dependency[],
): T[] {
  const cycle = findCycle(tasks, deps);
  if (cycle) throw new Error("Dependency cycle: " + cycle.join(" -> "));
  const done = new Set(tasks.filter(t => t.status === "done").map(t => t.id));
  const blocked = new Set(deps.filter(d => !done.has(d.dependsOnId)).map(d => d.taskId));
  return tasks.filter(t => !blocked.has(t.id) &&
    (t.status === "ready" || t.status === "blocked" || t.status === "changes_requested"));
}
