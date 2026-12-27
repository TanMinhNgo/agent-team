"use client";

import { AnimatePresence, motion } from "motion/react";
import { CliKind, type CliConcurrency, type RuleParams, type SettingsRoles, type SettingsView as Settings, type StatusView } from "@agent-team/shared";
import { useState } from "react";
import { BotAvatar } from "@/components/bot";
import { ActionError, LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, useAction, useSettings, useStatus } from "@/lib/api";
import { CLI_NAME } from "@/lib/crew";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Layer = RuleParams["layer"];
const CLI_NOTE: Record<CliKind, string> = {
  claude: "Quyền cấp theo từng công cụ của vai.",
  codex: "Chạy trong sandbox, chỉ ghi được trong thư mục của task.",
  cursor: "Chạy qua PowerShell. Quyền ghi trong file cấu hình riêng của task.",
  agy: "Chạy với hồ sơ tạm, không nạp MCP cá nhân.",
};

function CliCard({ cli, value, queue, onChange }: { cli: CliKind; value: number; queue?: StatusView["queues"][number]; onChange: (n: number) => void }) {
  return (
    <article className="elevated flex flex-col gap-3 rounded-2xl bg-card p-5">
      <header className="flex items-center justify-between gap-2">
        <h3 className="title flex items-center gap-2.5 text-[18px] font-semibold"><BotAvatar kind={cli} state={queue?.paused ? "paused" : "idle"} size={40} />{CLI_NAME[cli]}</h3>
        <span className={cn("text-[13px] font-semibold", queue?.paused ? "text-st-red-ink" : "text-ink-2")}>
          {!queue ? "" : queue.paused ? `${queue.paused} lượt tạm dừng` : queue.running ? `${queue.running} lượt đang chạy` : "Đang rảnh"}
        </span>
      </header>
      <p className="text-[13px] leading-snug text-ink-2">{CLI_NOTE[cli]}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <span className="text-[13px]">Chạy song song</span>
        <div className="flex items-center rounded-[10px] bg-secondary p-0.5" role="group" aria-label={`Số lượt chạy song song của ${cli}`}>
          <Button variant="ghost" size="icon" className="size-9 rounded-lg" aria-label="Giảm" disabled={value <= 1} onClick={() => onChange(value - 1)}>−</Button>
          <motion.span key={value} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring} className="w-7 text-center font-semibold tabular-nums">{value}</motion.span>
          <Button variant="ghost" size="icon" className="size-9 rounded-lg" aria-label="Tăng" disabled={value >= 32} onClick={() => onChange(value + 1)}>+</Button>
        </div>
      </div>
    </article>
  );
}

export function SettingsView() {
  const { data, error } = useSettings();
  const { data: status } = useStatus();
  if (!data) return <LoadState error={error} />;
  return <SettingsForm saved={data} status={status} />;
}

function SettingsForm({ saved, status }: { saved: Settings; status?: StatusView }) {
  const { busy, error, run } = useAction();
  // Unsaved edits lie on top of the saved settings; saving clears each part as the server accepts it.
  const [roleEdits, setRoleEdits] = useState<SettingsRoles["roles"]>({});
  const [limitEdits, setLimitEdits] = useState<Partial<CliConcurrency>>({});
  const [ruleEdits, setRuleEdits] = useState<Partial<Record<Layer, string>>>({});
  const roles = { ...saved.roles, ...roleEdits };
  const concurrency = { ...saved.concurrency, ...limitEdits };
  const rules = { ...saved.rules, ...ruleEdits };
  const dirty = Object.keys(roleEdits).length + Object.keys(limitEdits).length + Object.keys(ruleEdits).length;
  const invalid = Object.values(roles).some((r) => r.cli === r.reviewer);

  const save = () => run(async () => {
    if (Object.keys(roleEdits).length) { await api.saveRoles({ roles }); setRoleEdits({}); }
    if (Object.keys(limitEdits).length) { await api.saveConcurrency(concurrency); setLimitEdits({}); }
    for (const [layer, content] of Object.entries(ruleEdits) as [Layer, string][]) {
      await api.saveRule(layer, content);
      setRuleEdits((r) => { const rest = { ...r }; delete rest[layer]; return rest; });
    }
  });
  const merged = ([["Global", rules.global], ["Role", rules.role], ["Project", rules.project]] as const)
    .filter(([, text]) => text.trim()).map(([name, text]) => `## ${name}\n${text.trim()}`).join("\n\n");

  const section = "flex scroll-mt-24 flex-col gap-3.5 lg:scroll-mt-20";
  const h2 = "title text-[20px] font-semibold";

  return (
    <div className="flex flex-wrap items-start gap-8 p-6 lg:p-8">
      <nav aria-label="Mục cấu hình" className="-mx-6 flex w-[calc(100%+3rem)] gap-1 overflow-x-auto px-6 [scrollbar-width:none] lg:mx-0 lg:w-auto lg:flex-col lg:gap-0 lg:overflow-visible lg:border-l-2 lg:border-ink/10 lg:px-0 lg:sticky lg:top-[88px]">
        {[["#cli", "CLI"], ["#roles", "Vai trò và quyền"], ["#rules", "Rule 3 tầng"], ["#infra", "Hạ tầng"]].map(([h, l]) => (
          <a key={h} href={h} className="shrink-0 whitespace-nowrap rounded-full bg-secondary px-3 py-2 text-[14px] hover:text-st-blue lg:rounded-none lg:bg-transparent">{l}</a>
        ))}
      </nav>

      <main className="flex min-w-0 flex-[999_1_300px] flex-col gap-10 pb-24">
        <header>
          <h1 className="display text-[24px] font-semibold sm:text-[28px]">Cấu hình</h1>
          <p className="mt-1.5 max-w-[66ch] leading-relaxed text-ink-2">Lưu vào config/roles.yaml và thư mục config/rules. Thay đổi áp dụng cho task bắt đầu sau khi lưu, task đang chạy giữ cấu hình cũ.</p>
        </header>

        <section id="cli" className={section}>
          <h2 className={h2}>CLI trên máy này</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">{CliKind.options.map((cli) => (
            <CliCard key={cli} cli={cli} value={concurrency[cli]} queue={status?.queues.find((q) => q.cli === cli)} onChange={(n) => setLimitEdits((l) => ({ ...l, [cli]: n }))} />
          ))}</div>
          <p className="text-[13px] text-ink-2">Không bao giờ dùng --dangerously-skip-permissions hay --yolo. Quyền của từng CLI lấy từ vai trò bên dưới.</p>
        </section>

        <section id="roles" className={section}>
          <h2 className={h2}>Vai trò và quyền</h2>
          <div className="elevated overflow-x-auto rounded-2xl bg-card">
            <Table className="min-w-[780px]">
              <TableHeader>
                <TableRow className="bg-fill hover:bg-fill">
                  <TableHead className="w-[11%] pl-4">Vai</TableHead><TableHead className="w-[14%]">CLI làm</TableHead><TableHead className="w-[14%]">CLI review</TableHead>
                  <TableHead className="w-[61%] pr-4">Công cụ được phép</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(roles).map(([name, r]) => {
                  const bad = r.cli === r.reviewer;
                  return (
                    <TableRow key={name} className={cn("align-top", bad && "bg-st-red/5")}>
                      <TableCell className="pl-4 font-semibold">{name}</TableCell>
                      {(["cli", "reviewer"] as const).map((k) => (
                        <TableCell key={k}>
                          <Select value={r[k]} onValueChange={(v) => setRoleEdits((e) => ({ ...e, [name]: { ...r, [k]: CliKind.parse(v) } }))}>
                            <SelectTrigger aria-label={`${k === "cli" ? "CLI làm" : "CLI review"} ${name}`} aria-invalid={bad} className="h-9 w-full rounded-lg bg-card"><SelectValue /></SelectTrigger>
                            <SelectContent>{CliKind.options.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                          </Select>
                        </TableCell>
                      ))}
                      <TableCell className="whitespace-normal pr-4">
                        <span className="font-mono text-[12.5px]">{r.allowedTools.join(", ")}</span>
                        {bad && <span className="block text-[13px] text-st-red-ink">CLI review phải khác CLI làm.</span>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>

        <section id="rules" className={section}>
          <h2 className={h2}>Rule 3 tầng</h2>
          <p className="max-w-[66ch] leading-relaxed text-ink-2">Ghép theo thứ tự toàn cục, vai, dự án. Tầng sau thắng khi trùng. Kết quả ghi vào CLAUDE.md, AGENTS.md và GEMINI.md trong thư mục làm việc của mỗi task, không commit vào repo của bạn.</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            {([["global", "Toàn cục"], ["role", "Theo vai"], ["project", "Theo dự án"]] as const).map(([k, l]) => (
              <div key={k} className="flex flex-col gap-1.5">
                <Label htmlFor={`r-${k}`} className="text-[14px] font-semibold">{l}</Label>
                <Textarea id={`r-${k}`} rows={7} value={rules[k]} maxLength={50000} spellCheck={false} placeholder="- Mỗi dòng một rule" onChange={(e) => setRuleEdits((r) => ({ ...r, [k]: e.target.value }))}
                  className="rounded-xl bg-card font-mono text-[12.5px] leading-relaxed" />
              </div>
            ))}
          </div>
          <div className="elevated overflow-hidden rounded-2xl bg-card">
            <p className="border-b border-hair bg-fill px-4 py-2.5 text-[13px] text-ink-2">Xem trước nội dung agent sẽ đọc</p>
            <pre className="whitespace-pre-wrap bg-code p-4 font-mono text-[12.5px] leading-relaxed text-[#d5ddee]">{merged || "Chưa có rule nào."}</pre>
          </div>
        </section>

        <section id="infra" className={section}>
          <h2 className={h2}>Hạ tầng</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            {([["Postgres", status?.postgres, "Lưu dự án, task và lịch sử chạy"], ["Redis", status?.redis, "Hàng đợi các lượt chạy"]] as const).map(([name, state, about]) => (
              <div key={name} className="rounded-2xl bg-card p-4 ring-1 ring-ink/5">
                <p className="flex items-center gap-2 font-semibold"><span aria-hidden className={cn("size-2.5 rounded-full", state === "up" ? "bg-st-green" : state === "down" ? "bg-st-red" : "bg-st-off")} />{name}</p>
                <p className="mt-1 text-[13px]">{state === "up" ? "Đang chạy" : state === "down" ? "Không phản hồi. Chạy npm run infra:up." : "Đang kiểm tra"}</p>
                <p className="text-[13px] text-ink-2">{about}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Save bar rises from the bottom edge only once there is something to save, and leaves the same way. */}
      <AnimatePresence>
        {dirty > 0 && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={spring}
            className="bg-card shadow-(--shadow-2) fixed inset-x-0 bottom-20 md:bottom-4 z-20 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-3 rounded-2xl px-4 py-3 ring-1 ring-ink/5">
            <span className="text-[13px] text-ink-2">{invalid ? "Có vai đang tự review chính nó" : `${dirty} thay đổi chưa lưu`}</span>
            <Button disabled={busy || invalid} onClick={save}>{busy ? "Đang lưu…" : "Lưu cấu hình"}</Button>
            <ActionError message={error} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
