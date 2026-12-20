"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cliConfigs, type Cli } from "@/lib/mock";
import { spring } from "@/lib/motion";
import { TONE } from "@/lib/status";
import { cn } from "@/lib/utils";

const STEPS = [
  ["Lead lập plan", "Đọc ý tưởng và repo, viết plan.json gồm task, phụ thuộc, tiêu chí nghiệm thu."],
  ["Kiểm tra plan", "Hệ thống kiểm schema, id trùng, phụ thuộc trỏ sai và vòng lặp. Lỗi thì gửi lại Lead."],
  ["Bạn duyệt và giao task", "Sửa vai, CLI làm, CLI review, tiêu chí. Duyệt để bắt đầu."],
  ["Agent làm và kiểm chứng", "Task không phụ thuộc chạy trước. Test, lint, build chạy thật, rồi CLI khác review."],
  ["Bạn duyệt merge", "Merge xong thì task phụ thuộc được mở khoá."],
] as const;

const MODES = [
  { id: "existing", label: "Dùng repo có sẵn", hint: "Lead đọc code hiện có trước khi lập plan", path: "Đường dẫn repo", value: "F:\\Code\\bookshop" },
  { id: "new", label: "Tạo repo mới", hint: "git init trong thư mục trống", path: "Tạo tại", value: "F:\\Code\\bookshop-new" },
] as const;

/** A row of selectable cards; the accent outline slides to the chosen card. */
function ChoiceCards<T extends string>({ name, items, value, onChange }: {
  name: string; value: T; onChange: (v: T) => void;
  items: { id: T; title: React.ReactNode; hint: React.ReactNode; disabled?: boolean }[];
}) {
  return (
    <div role="radiogroup" aria-label={name} className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" role="radio" aria-checked={on} disabled={it.disabled} onClick={() => onChange(it.id)}
            className="relative min-h-16 rounded-xl bg-fill px-3.5 py-3 text-left transition-transform active:scale-[0.98] disabled:opacity-55 motion-reduce:active:scale-100">
            {on && <motion.span layoutId={`choice-${name}`} transition={spring} className="absolute inset-0 rounded-xl bg-white ring-2 ring-st-blue" />}
            <span className="relative block font-semibold">{it.title}</span>
            <span className="relative block text-[13.5px] text-ink-2">{it.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-[15px] font-semibold">{label}</Label>
      {children}
      {hint && <span className="text-[14px] text-ink-2">{hint}</span>}
    </div>
  );
}

const box = "rounded-2xl bg-card p-5 elevated flex flex-col gap-5";
const legend = "title text-[19px] font-semibold";

export function NewProjectForm() {
  const [mode, setMode] = useState<(typeof MODES)[number]["id"]>("existing");
  const [lead, setLead] = useState<Cli>("claude");
  const [step, setStep] = useState(-1); // -1 = not sent yet
  const m = MODES.find((x) => x.id === mode)!;

  // shortcut: simulates the Lead's progress until the server streams real plan status over SSE.
  useEffect(() => {
    if (step < 0 || step >= 2) return;
    const id = setTimeout(() => setStep((s) => s + 1), 1600);
    return () => clearTimeout(id);
  }, [step]);

  return (
    <div className="flex flex-wrap items-start gap-10">
      <form className="flex max-w-[760px] flex-[3_1_520px] flex-col gap-7" onSubmit={(e) => { e.preventDefault(); setStep(0); }}>
        <header>
          <h1 className="display font-heading text-[34px] font-bold">Giao ý tưởng mới cho Lead</h1>
          <p className="mt-1.5 max-w-[62ch] leading-relaxed text-ink-2">Mô tả thứ bạn muốn làm. Lead đọc ý tưởng và repo, rồi đề xuất danh sách task kèm tiêu chí nghiệm thu. Chưa có gì chạy cho tới khi bạn duyệt plan.</p>
        </header>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Ý tưởng</legend>
          <Field id="np-name" label="Tên dự án"><Input id="np-name" defaultValue="Cửa hàng sách mini" className="h-11 rounded-xl text-[15px]" /></Field>
          <Field id="np-idea" label="Bạn muốn làm gì?" hint="Viết như đang giao cho một nhóm dev: ai dùng, làm được gì, giới hạn gì. Càng rõ, plan càng ít task thừa.">
            <Textarea id="np-idea" rows={6} className="rounded-xl text-[15px] leading-relaxed"
              defaultValue="Trang bán sách nhỏ cho một hiệu sách độc lập. Khách xem danh mục, lọc theo thể loại, thêm vào giỏ và thanh toán giả lập (chưa nối cổng thanh toán thật). Có trang quản trị đơn giản để thêm sách. Chạy được bằng docker compose trên máy tôi." />
          </Field>
          <Field id="np-tech" label="Ràng buộc kỹ thuật" hint="Ghi vào lớp rule dự án, mọi agent đều đọc khi làm task.">
            <Textarea id="np-tech" rows={3} className="rounded-xl font-mono text-[13.5px] leading-relaxed"
              defaultValue="Node 20, TypeScript strict. API bằng Fastify, DB Postgres. Frontend Next.js. Test bằng Vitest. Không thêm thư viện UI." />
          </Field>
        </fieldset>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Repo</legend>
          <ChoiceCards name="repo" value={mode} onChange={setMode} items={MODES.map((x) => ({ id: x.id, title: x.label, hint: x.hint }))} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <Field id="np-path" label={m.path}><Input id="np-path" key={mode} defaultValue={m.value} className="h-11 rounded-xl font-mono text-[13.5px]" /></Field>
            <Field id="np-base" label="Nhánh gốc"><Input id="np-base" defaultValue="main" className="h-11 rounded-xl font-mono text-[13.5px]" /></Field>
          </div>
          <p className="text-[14px] text-ink-2">Mỗi task có worktree riêng tại <code className="font-mono text-[13px]">C:\agw\&lt;taskId&gt;</code> và nhánh <code className="font-mono text-[13px]">task/&lt;taskId&gt;-&lt;tên&gt;</code>, merge về nhánh gốc khi bạn duyệt.</p>
        </fieldset>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Lead và giới hạn</legend>
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold">CLI lập plan</span>
            <ChoiceCards name="lead" value={lead} onChange={setLead} items={cliConfigs.map((c) => ({
              id: c.cli, disabled: c.state === "quota",
              title: <span className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-full" style={{ background: TONE[c.state === "ok" ? "green" : c.state === "warn" ? "amber" : "red"].lamp }} />{c.cli}</span>,
              hint: c.label,
            }))} />
            <span className="text-[14px] text-ink-2">Lead chỉ đọc repo và viết plan.json. Không sửa code, không chạy lệnh ghi.</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-4">
            <Field id="np-max" label="Số task tối đa"><Input id="np-max" type="number" defaultValue={12} className="h-11 rounded-xl" /></Field>
            <Field id="np-att" label="Số lần thử mỗi task"><Input id="np-att" type="number" defaultValue={3} className="h-11 rounded-xl" /></Field>
            <Field id="np-par" label="Chạy song song tối đa"><Input id="np-par" type="number" defaultValue={4} className="h-11 rounded-xl" /></Field>
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex items-start gap-2.5"><Checkbox checked disabled className="mt-0.5" /><span>Duyệt plan trước khi chạy<span className="block text-[14px] text-ink-2">Luôn bật. Không task nào chạy khi plan chưa được duyệt.</span></span></label>
            <label className="flex items-start gap-2.5"><Checkbox defaultChecked className="mt-0.5" /><span>Duyệt trước mỗi lần merge<span className="block text-[14px] text-ink-2">Tắt thì task đạt kiểm chứng và review sẽ tự merge.</span></span></label>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" disabled={step >= 0} className="h-12 rounded-xl px-5 text-[15px]">{step >= 0 ? "Đã gửi cho Lead" : "Gửi cho Lead lập plan"}</Button>
          <Button type="button" variant="outline" className="h-12 rounded-xl px-5 text-[15px]">Lưu nháp</Button>
          <span className="text-[14px] text-ink-2">Lead thường mất 2 đến 5 phút.</span>
        </div>
      </form>

      <aside className="flex max-w-[420px] flex-[1_1_300px] flex-col gap-6 lg:sticky lg:top-8">
        <section className="elevated rounded-2xl bg-card p-5" aria-live="polite">
          <h2 className="title mb-3 text-[19px] font-semibold">{step < 0 ? "Sau khi gửi" : "Tiến độ"}</h2>
          <ol className="flex flex-col gap-3.5">
            {STEPS.map(([title, text], i) => {
              const state = step < 0 ? (i === 0 ? "next" : "todo") : i < step ? "done" : i === step ? "active" : "todo";
              return (
                <li key={title} className="grid grid-cols-[28px_1fr] gap-2.5 leading-snug">
                  <motion.span layout transition={spring}
                    className={cn("flex size-[26px] items-center justify-center rounded-full border-2 text-[14px] font-bold",
                      state === "done" && "border-st-green bg-st-green text-white",
                      state === "active" && "border-st-blue bg-st-blue text-white lamp-live",
                      state === "next" && "border-st-blue bg-st-blue text-white",
                      state === "todo" && "border-black/20 bg-white")}>
                    {state === "done" ? "✓" : i + 1}
                  </motion.span>
                  <span><span className="block font-semibold">{title}</span><span className="text-[14px] text-ink-2">{text}</span></span>
                </li>
              );
            })}
          </ol>
          <AnimatePresence>
            {step >= 2 && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="mt-4 rounded-xl bg-st-blue/8 p-3">
                <p className="text-[15px]">Plan có 4 task, 1 cảnh báo cần sửa trước khi duyệt.</p>
                <Button asChild className="mt-2 h-11 rounded-xl px-4 text-[15px]"><Link href="/projects/notes/plan">Xem và giao task</Link></Button>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
        <section className="rounded-2xl bg-card p-5 ring-1 ring-black/5">
          <h2 className="title mb-2 text-[19px] font-semibold">Brief Lead sẽ nhận</h2>
          <pre className="whitespace-pre-wrap rounded-xl bg-code p-3 font-mono text-[12.5px] leading-relaxed text-[#f2f2f7]">{`.agent-tasks/lead/brief.md
- Ý tưởng, ràng buộc kỹ thuật
- Cây thư mục repo (đọc được)
- Vai có sẵn: dev-be, dev-fe, qa, devops
- Trả về plan.json theo schema Plan
- Tối đa 12 task, mỗi task có tiêu chí`}</pre>
        </section>
      </aside>
    </div>
  );
}
