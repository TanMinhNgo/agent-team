import type { Task } from "./view";

export type DiffFile = Task["files"][number];
export type DiffLine = NonNullable<DiffFile["lines"]>[number];
export type DiffRow = { left?: DiffLine; right?: DiffLine; hunk?: string };

/** Line numbers for both sides, counted from each hunk header ("@@ -3,2 +4,5 @@"). */
export function numbered(lines: DiffLine[]): DiffLine[] {
  let a = 0, b = 0;
  return lines.map((line) => {
    if (line.kind === "@") {
      const at = /-(\d+)(?:,\d+)? \+(\d+)/.exec(line.code);
      a = Number(at?.[1] ?? 0); b = Number(at?.[2] ?? 0);
      return line;
    }
    return { ...line, a: line.kind === "+" ? undefined : a++, b: line.kind === "-" ? undefined : b++ };
  });
}

/** Side-by-side rows: a run of removals sits next to the additions that replace it. */
export function splitRows(lines: DiffLine[]): DiffRow[] {
  const rows: DiffRow[] = [];
  let removed: DiffLine[] = [], added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) { rows.push({ left: removed[i], right: added[i] }); }
    removed = []; added = [];
  };
  for (const line of lines) {
    if (line.kind === "-") { if (added.length) flush(); removed.push(line); }
    else if (line.kind === "+") added.push(line);
    else { flush(); rows.push(line.kind === "@" ? { hunk: line.code } : { left: line, right: line }); }
  }
  flush();
  return rows;
}

/** Review comments on one file; `line` is set when the reviewer named one ("src/a.ts:12"). */
export function fileComments(path: string, comments: NonNullable<Task["review"]>["comments"] = []) {
  return comments.flatMap((c) => {
    const at = c.where.indexOf(path);
    if (at < 0 || /[\w./-]/.test(c.where.charAt(at - 1))) return [];
    const rest = c.where.slice(at + path.length);
    return /^[\w./-]/.test(rest) ? [] : [{ ...c, line: Number(/^:(\d+)/.exec(rest)?.[1]) || undefined }];
  });
}
