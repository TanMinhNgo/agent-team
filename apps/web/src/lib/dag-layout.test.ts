import { describe, expect, it } from "vitest";
import { layoutDag } from "./dag-layout";

describe("layoutDag", () => {
  it("puts each node one column after its deepest dependency", () => {
    const { placed, edges } = layoutDag([
      { id: "a", dependsOn: [] },
      { id: "b", dependsOn: ["a"] },
      { id: "c", dependsOn: ["a"] },
      { id: "d", dependsOn: ["b", "a"] },
    ]);
    const col = Object.fromEntries(placed.map((p) => [p.id, [p.col, p.row]]));
    expect(col).toEqual({ a: [0, 0], b: [1, 0], c: [1, 1], d: [2, 0] });
    expect(edges).toHaveLength(4);
  });

  it("ignores unknown deps and rejects cycles", () => {
    expect(layoutDag([{ id: "a", dependsOn: ["ghost"] }]).placed[0]?.col).toBe(0);
    expect(() => layoutDag([{ id: "a", dependsOn: ["b"] }, { id: "b", dependsOn: ["a"] }])).toThrow(/Cycle/);
  });
});
