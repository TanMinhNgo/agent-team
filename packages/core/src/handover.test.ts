import { expect, it } from "vitest";
import { nextCli } from "./handover.js";

const base = { cli: "claude", reviewer: "codex", workers: ["claude"] } as const;

it("hands work to the first free CLI that is not the reviewer", () => {
  expect(nextCli({ ...base, kind: "work", unavailable: new Set(["claude"]) })).toBe("cursor");
  expect(nextCli({ ...base, kind: "work", unavailable: new Set(["claude", "cursor"]) })).toBe("agy");
});
it("lets a CLI that already worked on the task take the work back", () => {
  expect(nextCli({ kind: "work", cli: "cursor", reviewer: "codex", workers: ["claude", "cursor"], unavailable: new Set(["cursor"]) })).toBe("claude");
});
it("never hands a review to a CLI that worked on the task", () => {
  expect(nextCli({ kind: "review", cli: "cursor", reviewer: "codex", workers: ["claude", "cursor"], unavailable: new Set(["codex"]) })).toBe("agy");
  expect(nextCli({ ...base, kind: "review", workers: [], unavailable: new Set(["codex"]) })).toBe("cursor");
});
it("returns nothing when every other CLI is ruled out", () => {
  expect(nextCli({ ...base, kind: "work", unavailable: new Set(["claude", "cursor", "agy"]) })).toBeUndefined();
  expect(nextCli({ ...base, kind: "review", workers: ["claude", "cursor", "agy"], unavailable: new Set(["codex"]) })).toBeUndefined();
});
