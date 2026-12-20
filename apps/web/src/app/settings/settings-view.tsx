"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { CLIS, type Cli, cliConfigs, roleConfigs } from "@/lib/mock";
import { spring } from "@/lib/motion";
import { TONE } from "@/lib/status";
import { cn } from "@/lib/utils";

const STATE = { ok: ["green", "border-black/5"], warn: ["amber", "border-black/5"], quota: ["red", "border-st-red"] } as const;
const OUTS = [{ value: "CLAUDE.md", reader: "claude" }, { value: "AGENTS.md", reader: "codex, cursor" }, { value: "GEMINI.md", reader: "agy" }] as const;
type Out = (typeof OUTS)[number]["value"];

const RULES = {
  global: "- Code and commits in English.\n- Conventional Commits.\n- Do not edit files outside this worktree.\n- Write results to .agent-tasks/<id>/result.json.",
  role: "- Write the test before changing logic.\n- Validate every HTTP input with Zod.\n- Do not change the DB schema unless the brief asks.",
  project: "- Node 20, TypeScript strict.\n- API: Fastify. DB: Postgres.\n- Frontend: Next.js, no extra UI library.\n- Tests with Vitest.",
};

function CliCard({ c, onDirty }: { c: (typeof cliConfigs)[number]; onDirty: () => void }) {
  const [probe, setProbe] = useState<"idle" | "running" | "ok">("idle");
  const [n, setN] = useState(c.concurrency);
  const [tone, border] = STATE[c.state];
  const run = () => { setProbe("running"); setTimeout(() => setProbe("ok"), 1400); }; // shortcut: fake probe until the runner exposes a health check

  return (
    <article className={cn("elevated flex flex-col gap-3 rounded-2xl border bg-card p-5", border)}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="title flex items-center gap-2 text-[20px] font-bold">
          <span aria-hidden className="size-3 rounded-full border-2" style={{ borderColor: TONE[tone].lamp, background: c.state === "quota" ? "transparent" : TONE[tone].lamp }} />{c.cli}
        </h3>
        <span className="text-[14px] font-semibold" style={{ color: TONE[tone].ink }}>{c.label}</span>
      </header>
      <dl className="grid grid-cols-[88px_1fr] gap-x-2.5 gap-y-1.5 text-[14px]">
        <dt className="text-ink-2">Đường dẫn</dt><dd className="break-all font-mono text-[12px]">{c.path}</dd>
        <dt className="text-ink-2">Phiên bản</dt><dd>{c.version}</dd>
        <dt className="text-ink-2">Headless</dt><dd className="font-mono text-[12px]">{c.headless}</dd>
        <dt className="text-ink-2">Resume</dt><dd className="font-mono text-[12px]">{c.resume}</dd>
      </dl>
      {"warn" in c && c.warn && <p className="rounded-xl bg-st-amber/12 px-3 py-2 text-[14px] leading-snug">{c.warn}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px]">Chạy song song</span>
        <div className="flex items-center rounded-[10px] bg-secondary p-0.5" role="group" aria-label={`Số luồng ${c.cli}`}>
          <Button variant="ghost" size="icon" className="size-8 rounded-lg" aria-label="Giảm" onClick={() => { setN((x) => Math.max(1, x - 1)); onDirty(); }}>−</Button>
          <motion.span key={n} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring} className="w-7 text-center font-semibold tabular-nums">{n}</motion.span>
          <Button variant="ghost" size="icon" className="size-8 rounded-lg" aria-label="Tăng" onClick={() => { setN((x) => Math.min(4, x + 1)); onDirty(); }}>+</Button>
        </div>
        <span className="flex-1" />
        <Button variant="outline" className="h-10 rounded-xl px-3" disabled={probe === "running"} onClick={run}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={probe} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}>
              {probe === "idle" ? "Chạy thử headless" : probe === "running" ? "Đang chạy thử…" : "✓ Khớp adapter, 3.2s"}
            </motion.span>
          </AnimatePresence>
        </Button>
      </div>
    </article>
  );
}

export function SettingsView() {
  const [dirty, setDirty] = useState(0);
  const touch = () => setDirty((d) => d + 1);
  const [roles, setRoles] = useState(roleConfigs);
  const [rules, setRules] = useState(RULES);
  const [out, setOut] = useState<Out>("CLAUDE.md");
  const setRole = (role: string, patch: Partial<(typeof roleConfigs)[number]>) => { setRoles((rs) => rs.map((r) => (r.role === role ? { ...r, ...patch } : r))); touch(); };
  const merged = `# Rules (merged: global → role dev-be → project bookshop)\n\n## Global\n${rules.global}\n\n## Role: dev-be\n${rules.role}\n\n## Project\n${rules.project}`;

  const section = "flex scroll-mt-24 flex-col gap-3.5 lg:scroll-mt-6";
  const h2 = "title text-[24px] font-bold";

  return (
    <div className="flex flex-wrap items-start gap-8 p-6 lg:p-8">
      <nav aria-label="Mục cấu hình" className="-mx-6 flex w-[calc(100%+3rem)] gap-1 overflow-x-auto px-6 [scrollbar-width:none] lg:mx-0 lg:w-auto lg:flex-col lg:gap-0 lg:overflow-visible lg:border-l-2 lg:border-black/10 lg:px-0 lg:sticky lg:top-8">
        {[["#cli", "CLI"], ["#roles", "Vai trò và quyền"], ["#rules", "Rule 3 tầng"], ["#infra", "Hạ tầng"]].map(([h, l]) => (
          <a key={h} href={h} className="shrink-0 whitespace-nowrap rounded-full bg-secondary px-3 py-2 text-[15px] hover:text-st-blue lg:rounded-none lg:bg-transparent">{l}</a>
        ))}
      </nav>

      <main className="flex min-w-0 flex-[999_1_640px] flex-col gap-10 pb-24">
        <header>
          <h1 className="display font-heading text-[34px] font-bold">Cấu hình</h1>
          <p className="mt-1.5 max-w-[66ch] leading-relaxed text-ink-2">Lưu vào config/roles.yaml và thư mục config/rules. Thay đổi áp dụng cho task bắt đầu sau khi lưu, task đang chạy giữ cấu hình cũ.</p>
        </header>

        <section id="cli" className={section}>
          <h2 className={h2}>CLI trên máy này</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3.5">{cliConfigs.map((c) => <CliCard key={c.cli} c={c} onDirty={touch} />)}</div>
          <p className="text-[14px] text-ink-2">Không bao giờ dùng --dangerously-skip-permissions hay --yolo. Quyền của từng CLI lấy từ vai trò bên dưới.</p>
        </section>

        <section id="roles" className={section}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={h2}>Vai trò và quyền</h2>
            <Button variant="ghost" className="h-10 rounded-xl border border-dashed border-black/25 px-3 text-ink-2">Thêm vai</Button>
          </div>
          <div className="elevated overflow-x-auto rounded-2xl bg-card">
            <Table className="min-w-[780px]">
              <TableHeader>
                <TableRow className="bg-fill hover:bg-fill">
                  <TableHead className="w-[11%] pl-4">Vai</TableHead><TableHead className="w-[14%]">CLI làm</TableHead><TableHead className="w-[14%]">CLI review</TableHead>
                  <TableHead className="w-[50%]">Công cụ được phép</TableHead><TableHead className="w-[11%] pr-4">Số lần thử</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roles.map((r) => {
                  const bad = r.cli === r.reviewer;
                  return (
                    <TableRow key={r.role} className={cn("align-top", bad && "bg-st-red/5")}>
                      <TableCell className="pl-4 font-semibold">{r.role}</TableCell>
                      {(["cli", "reviewer"] as const).map((k) => (
                        <TableCell key={k}>
                          <Select value={r[k]} onValueChange={(v) => setRole(r.role, { [k]: v as Cli })}>
                            <SelectTrigger aria-label={`${k === "cli" ? "CLI làm" : "CLI review"} ${r.role}`} aria-invalid={bad} className="h-9 w-full rounded-lg bg-white"><SelectValue /></SelectTrigger>
                            <SelectContent>{CLIS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                          </Select>
                        </TableCell>
                      ))}
                      <TableCell className="whitespace-normal">
                        <span className="font-mono text-[12.5px]">{r.tools}</span>
                        {bad ? <span className="block text-[13px] text-st-red-ink">CLI review phải khác CLI làm.</span>
                          : r.note && <span className="block text-[13px] text-ink-2">{r.note}</span>}
                      </TableCell>
                      <TableCell className="pr-4">{r.attempts}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>

        <section id="rules" className={section}>
          <h2 className={h2}>Rule 3 tầng</h2>
          <p className="max-w-[66ch] leading-relaxed text-ink-2">Ghép theo thứ tự toàn cục, vai, dự án. Tầng sau thắng khi trùng. Kết quả ghi vào CLAUDE.md, AGENTS.md và GEMINI.md trong worktree của mỗi task.</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            {([["global", "Toàn cục"], ["role", "Theo vai: dev-be"], ["project", "Dự án: Cửa hàng sách mini"]] as const).map(([k, l]) => (
              <div key={k} className="flex flex-col gap-1.5">
                <Label htmlFor={`r-${k}`} className="text-[15px] font-semibold">{l}</Label>
                <Textarea id={`r-${k}`} rows={7} value={rules[k]} onChange={(e) => { setRules((r) => ({ ...r, [k]: e.target.value })); touch(); }}
                  className="rounded-xl bg-white font-mono text-[12.5px] leading-relaxed" />
              </div>
            ))}
          </div>
          <div className="elevated overflow-hidden rounded-2xl bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-hair bg-fill p-2">
              <Segmented label="File kết quả" mono value={out} onChange={setOut} items={OUTS.map((o) => ({ value: o.value, label: o.value }))} />
              <span className="flex-1" />
              <span className="px-1 text-[13px] text-ink-2">Xem trước, đọc bởi {OUTS.find((o) => o.value === out)!.reader}</span>
            </div>
            <pre className="whitespace-pre-wrap bg-code p-4 font-mono text-[12.5px] leading-relaxed text-[#f2f2f7]">{merged}</pre>
          </div>
        </section>

        <section id="infra" className={section}>
          <h2 className={h2}>Hạ tầng</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            {[["Postgres 17", "127.0.0.1:5433 / agent_team", "7 bảng, migration 0000 đã chạy"], ["Redis 7", "127.0.0.1:6379", "noeviction, AOF bật, 3 job đang chờ"]].map(([n, a, s]) => (
              <div key={n} className="rounded-2xl bg-card p-4 ring-1 ring-black/5">
                <p className="flex items-center gap-2 font-semibold"><span aria-hidden className="size-2.5 rounded-full bg-st-green" />{n}</p>
                <p className="mt-1 font-mono text-[12.5px]">{a}</p><p className="mt-1 text-[14px] text-ink-2">{s}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            <div className="flex flex-col gap-1.5"><Label htmlFor="i-wt" className="text-[15px] font-semibold">Thư mục worktree</Label>
              <Input id="i-wt" defaultValue="C:\agw" onChange={touch} className="h-11 rounded-xl bg-white font-mono text-[13px]" />
              <span className="text-[13px] text-ink-2">Giữ đường dẫn ngắn để tránh giới hạn 260 ký tự của Windows.</span></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="i-log" className="text-[15px] font-semibold">Thư mục log NDJSON</Label>
              <Input id="i-log" defaultValue="F:\Python\project\agent-team\logs" onChange={touch} className="h-11 rounded-xl bg-white font-mono text-[13px]" />
              <span className="text-[13px] text-ink-2">Hiện dùng 214 MB. Xoá log của task đã merge sau 30 ngày.</span></div>
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-2xl p-4 ring-1 ring-black/10">
            <p className="flex-[1_1_320px] leading-relaxed"><span className="font-semibold">Đối soát hàng đợi với DB.</span> Run còn ở trạng thái đang chạy mà không có job trong Redis sẽ bị đánh dấu mồ côi và task quay về Sẵn sàng. Tự chạy mỗi lần khởi động.</p>
            <Button variant="outline" className="h-11 rounded-xl px-4 text-[15px]">Đối soát ngay</Button>
          </div>
        </section>
      </main>

      {/* Save bar rises from the bottom edge only once there is something to save, and leaves the same way. */}
      <AnimatePresence>
        {dirty > 0 && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={spring}
            className="material-light elevated fixed inset-x-0 bottom-4 z-20 mx-auto flex w-fit items-center gap-3 rounded-2xl px-4 py-3 ring-1 ring-black/5">
            <span className="text-[14px] text-ink-2">{dirty} thay đổi chưa lưu</span>
            <Button className="h-10 rounded-xl px-4" onClick={() => setDirty(0)}>Lưu cấu hình</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
