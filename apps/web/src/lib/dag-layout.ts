export const COL_W = 206;
export const ROW_H = 100;
export const NODE_W = 176;
export const NODE_H = 80;

type Node = { id: string; dependsOn: string[] };
export type Placed = { id: string; col: number; row: number; x: number; y: number };
export type Edge = { from: string; to: string; path: string };

/** Column = longest dependency chain to the node; rows keep input order within a column. */
export function layoutDag(nodes: Node[]): { placed: Placed[]; edges: Edge[]; width: number; height: number } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const col = new Map<string, number>();
  const depth = (id: string, seen: Set<string>): number => {
    const cached = col.get(id);
    if (cached !== undefined) return cached;
    if (seen.has(id)) throw new Error(`Cycle at ${id}`);
    seen.add(id);
    const deps = (byId.get(id)?.dependsOn ?? []).filter((d) => byId.has(d));
    const c = deps.length ? Math.max(...deps.map((d) => depth(d, seen))) + 1 : 0;
    col.set(id, c);
    return c;
  };

  const rows: number[] = [];
  const placed = nodes.map((n) => {
    const c = depth(n.id, new Set());
    const r = (rows[c] = (rows[c] ?? -1) + 1);
    return { id: n.id, col: c, row: r, x: c * COL_W, y: r * ROW_H };
  });

  const pos = new Map(placed.map((p) => [p.id, p]));
  const edges = nodes.flatMap((n) =>
    n.dependsOn.filter((d) => pos.has(d)).map((d) => {
      const a = pos.get(d)!, b = pos.get(n.id)!;
      const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
      const mid = x1 + (x2 - x1) / 2;
      return { from: d, to: n.id, path: `M${x1} ${y1} H${mid} V${y2} H${x2}` };
    }),
  );

  return {
    placed,
    edges,
    width: (Math.max(0, ...placed.map((p) => p.col)) * COL_W) + NODE_W,
    height: (Math.max(0, ...rows) * ROW_H) + NODE_H,
  };
}
