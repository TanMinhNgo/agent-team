import { lstatSync, mkdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunRequest } from "./agent-runner.js";
import { cursorPermissions } from "./permissions.js";

export const cursorConfig = ".cursor/cli.json";
const cursorBackup = ".cursor/cli.json.agent-team-backup";
const cursorCreated = ".cursor/cli.json.agent-team-created";
export const cursorRecoveryFiles = [cursorBackup, cursorCreated];

export function restoreCursorPolicy(cwd: string) {
  const dir = join(cwd, ".cursor");
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isDirectory()) throw Error("Invalid Cursor settings directory");
  const config = join(cwd, cursorConfig);
  const backup = join(cwd, cursorBackup);
  const created = join(cwd, cursorCreated);
  const original = lstatSync(backup, { throwIfNoEntry: false });
  const marker = lstatSync(created, { throwIfNoEntry: false });
  if (original && !original.isFile() || marker && !marker.isFile() || original && marker) {
    throw Error("Invalid Cursor settings backup");
  }
  if (original) renameSync(backup, config);
  if (marker) {
    if (lstatSync(config, { throwIfNoEntry: false })) unlinkSync(config);
    unlinkSync(created);
  }
}

export function installCursorPolicy(request: RunRequest) {
  const dir = join(request.cwd, ".cursor");
  const config = join(request.cwd, cursorConfig);
  const originalDir = lstatSync(dir, { throwIfNoEntry: false });
  if (originalDir && !originalDir.isDirectory()) throw Error("Invalid Cursor settings directory");
  if (!originalDir) mkdirSync(dir);
  const original = lstatSync(config, { throwIfNoEntry: false });
  if (original && !original.isFile()) throw Error("Invalid Cursor settings file");
  if (cursorRecoveryFiles.some(file => lstatSync(join(request.cwd, file), { throwIfNoEntry: false }))) {
    throw Error("Restore the existing Cursor settings backup before running again");
  }
  if (original) renameSync(config, join(request.cwd, cursorBackup));
  else writeFileSync(join(request.cwd, cursorCreated), "", { flag: "wx" });
  const restore = () => {
    restoreCursorPolicy(request.cwd);
    if (!originalDir) {
      try { rmdirSync(dir); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
      }
    }
  };
  try {
    writeFileSync(config, JSON.stringify(cursorPermissions(request.allowedTools, request.readOnly ?? false)), { flag: "wx" });
  } catch (error) {
    restore();
    throw error;
  }
  return restore;
}
