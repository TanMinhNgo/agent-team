import { layoutDag } from "./dag-layout";

type PlanTask = { id: string; dependsOn: string[]; cli: string; reviewer: string; criteria: string[] };
export type PlanCheck = { ok: boolean; title: string; detail: string };

// shortcut: mirrors the server-side Zod/DAG validation for the UI preview; the server stays the source of truth.
export function checkPlan(tasks: PlanTask[]): PlanCheck[] {
  const ids = tasks.map((t) => t.id);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  const missing = tasks.flatMap((t) => t.dependsOn.filter((d) => !ids.includes(d)).map((d) => `${t.id} → ${d}`));
  let cycle = "";
  try { layoutDag(tasks); } catch (e) { cycle = (e as Error).message; }
  const noCriteria = tasks.filter((t) => !t.criteria.some((c) => c.trim())).map((t) => t.id);
  const sameCli = tasks.filter((t) => t.cli === t.reviewer);

  return [
    { ok: dupes.length === 0, title: "Không trùng id", detail: dupes.length ? `Trùng: ${[...new Set(dupes)].join(", ")}` : `${ids[0]} tới ${ids.at(-1)}, đều duy nhất.` },
    { ok: missing.length === 0 && !cycle, title: "Phụ thuộc hợp lệ",
      detail: missing.length ? `Trỏ tới task không có: ${missing.join(", ")}` : cycle ? `Có vòng lặp (${cycle}).` : "Mọi phụ thuộc trỏ tới task có thật, không vòng lặp." },
    { ok: noCriteria.length === 0, title: "Có tiêu chí nghiệm thu", detail: noCriteria.length ? `Thiếu ở ${noCriteria.join(", ")}.` : "Mỗi task có ít nhất 1 tiêu chí." },
    { ok: sameCli.length === 0, title: "CLI review khác CLI làm",
      detail: sameCli.length ? `${sameCli.map((t) => `${t.id}: ${t.cli} vừa làm vừa review`).join("; ")}. Đổi CLI review để duyệt được.` : "Không task nào tự review." },
  ];
}
