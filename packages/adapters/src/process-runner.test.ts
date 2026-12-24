import { expect, it } from "vitest";
import { runCliProcess } from "./process-runner.js";

it.each([
  ['{"type":"turn.completed"}', "success", false, false],
  ['{"type":"turn.failed"}', "failure", false, false],
  ["", undefined, true, false],
  ['{"type":"turn.completed"}', "success", false, true],
] as const)("stops a hanging process tree after %j", async (event, outcome, timedOut, parentExits) => {
  const fakeCli = `
    const { spawn } = require("node:child_process");
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], { stdio: "inherit" });
    console.log(child.pid);
    process.stdout.write(${JSON.stringify(event.slice(0, 8))});
    setTimeout(() => console.log(${JSON.stringify(event.slice(8))}), 20);
    if (${parentExits}) child.unref();
    else setTimeout(() => {}, 8000);
  `;
  const result = await runCliProcess(process.execPath, ["-e", fakeCli], {
    cwd: process.cwd(), env: process.env, input: "", timeoutMs: 1500, graceMs: 100,
  });
  expect(result.error).toBeUndefined();
  expect(outcome === "success" ? result.processAlive : result.cleanupFailed).toBeFalsy();
  expect(result.outcome).toBe(outcome);
  expect(result.timedOut).toBe(timedOut);
  const descendant = Number(result.stdout.toString().split("\n")[0]);
  expect(descendant).toBeGreaterThan(0);
  if (process.platform === "win32") {
    expect(() => process.kill(descendant, 0)).toThrow(/ESRCH/);
  }
});
