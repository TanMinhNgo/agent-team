"use client";

import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { CliKind, type CreateProjectRequest } from "@agent-team/shared";
import { useState } from "react";
import { GithubFields } from "@/components/github-fields";
import { ActionError } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, useAction, useSettings, useStatus } from "@/lib/api";
import { ideaDraft } from "@/lib/idea-draft";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const STEPS = [
  ["Lead lập plan", "Đọc ý tưởng và repo, đề xuất task, phụ thuộc, tiêu chí nghiệm thu."],
  ["Kiểm tra plan", "Hệ thống kiểm schema, id trùng, phụ thuộc trỏ sai và vòng lặp. Lỗi thì gửi lại Lead."],
  ["Bạn duyệt và giao task", "Sửa vai, CLI làm, CLI review, tiêu chí. Duyệt để bắt đầu."],
  ["Agent làm và kiểm chứng", "Task không phụ thuộc chạy trước. Test, lint, build chạy thật, rồi CLI khác review."],
  ["Bạn duyệt merge", "Merge xong thì task phụ thuộc được mở khoá."],
] as const;

const MODES = [
  { id: "existing", label: "Dùng repo có sẵn", hint: "Lead đọc code hiện có trước khi lập plan", path: "Đường dẫn repo", placeholder: String.raw`D:\Code\cua-hang-sach` },
  { id: "new", label: "Tạo repo mới", hint: "git init trong thư mục trống", path: "Tạo tại", placeholder: String.raw`D:\Code\du-an-moi` },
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
            {on && <motion.span layoutId={`choice-${name}`} transition={spring} className="absolute inset-0 rounded-xl bg-card ring-2 ring-st-blue" />}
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
      <Label htmlFor={id} className="text-[14px] font-semibold">{label}</Label>
      {children}
      {hint && <span className="text-[13px] text-ink-2">{hint}</span>}
    </div>
  );
}

const box = "rounded-2xl bg-card p-5 elevated flex flex-col gap-5";
const legend = "title text-[18px] font-semibold";

export function NewProjectForm() {
  const [mode, setMode] = useState<(typeof MODES)[number]["id"]>("existing");
  const [lead, setLead] = useState<CliKind>();
  const [useGithub, setUseGithub] = useState(false);
  const [github, setGithub] = useState({ create: true, repo: "" });
  const router = useRouter();
  const { busy, error, run } = useAction();
  const { data: settings } = useSettings();
  const { data: status } = useStatus();
  const m = MODES.find((x) => x.id === mode)!;
  const leadCli = lead ?? settings?.roles.lead?.cli ?? "claude";

  async function submit(form: FormData) {
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const body: CreateProjectRequest = {
      name: field("name"), idea: field("idea"), repoPath: field("repoPath"), repoMode: mode, baseBranch: field("baseBranch"), leadCli,
      constraints: field("constraints").split("\n").map((l) => l.trim()).filter(Boolean),
      limits: { maxParallelTasks: Number(field("maxParallelTasks")) },
      ...(useGithub && { github: { ...github, repo: github.repo.trim() } }),
    };
    await run(async () => { const project = await api.createProject(body); ideaDraft.text = ""; router.push(`/projects/${project.id}`); });
  }

  return (
    <div className="flex flex-wrap items-start gap-10">
      <form className="flex max-w-[760px] min-w-0 flex-[3_1_300px] flex-col gap-7" onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>
        <header>
          <h1 className="display text-[24px] font-semibold sm:text-[28px]">Giao ý tưởng mới cho Lead</h1>
          <p className="mt-1.5 max-w-[62ch] leading-relaxed text-ink-2">Mô tả thứ bạn muốn làm. Lead đọc ý tưởng và repo, rồi đề xuất danh sách task kèm tiêu chí nghiệm thu. Chưa có gì chạy cho tới khi bạn duyệt plan.</p>
        </header>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Ý tưởng</legend>
          <Field id="np-name" label="Tên dự án"><Input id="np-name" name="name" required maxLength={200} placeholder="Cửa hàng sách mini" className="h-11 text-[14px]" /></Field>
          <Field id="np-idea" label="Bạn muốn làm gì?" hint="Viết như đang giao cho một nhóm dev: ai dùng, làm được gì, giới hạn gì. Càng rõ, plan càng ít task thừa.">
            <Textarea id="np-idea" name="idea" defaultValue={ideaDraft.text} required maxLength={20000} rows={6} className="rounded-xl text-[14px] leading-relaxed"
              placeholder="Trang bán sách nhỏ cho một hiệu sách độc lập. Khách xem danh mục, lọc theo thể loại, thêm vào giỏ và thanh toán giả lập." />
          </Field>
          <Field id="np-tech" label="Ràng buộc kỹ thuật" hint="Mỗi dòng một ràng buộc. Lead và mọi agent đều phải tuân theo.">
            <Textarea id="np-tech" name="constraints" rows={3} className="rounded-xl font-mono text-[13.5px] leading-relaxed"
              placeholder={"Node 20, TypeScript strict\nTest bằng Vitest\nKhông thêm thư viện UI"} />
          </Field>
        </fieldset>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Repo</legend>
          <ChoiceCards name="repo" value={mode} onChange={setMode} items={MODES.map((x) => ({ id: x.id, title: x.label, hint: x.hint }))} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <Field id="np-path" label={m.path}><Input id="np-path" name="repoPath" required maxLength={4096} spellCheck={false} placeholder={m.placeholder} className="font-mono text-[13.5px]" /></Field>
            <Field id="np-base" label="Nhánh gốc"><Input id="np-base" name="baseBranch" required maxLength={255} spellCheck={false} defaultValue="main" className="font-mono text-[13.5px]" /></Field>
          </div>
          <p className="text-[13px] text-ink-2">Mỗi task làm trên thư mục và nhánh riêng, chỉ merge về nhánh gốc khi bạn duyệt. {useGithub ? "Code được đẩy lên repo GitHub bên dưới." : "Không tự push lên đâu cả."}</p>
          <div className="flex items-center gap-2.5">
            <Checkbox id="np-github" checked={useGithub} onCheckedChange={(v) => setUseGithub(v === true)} />
            <Label htmlFor="np-github" className="text-[14px] font-semibold">Kết nối GitHub và làm việc qua pull request</Label>
          </div>
          {useGithub && <GithubFields value={github} onChange={setGithub} />}
        </fieldset>

        <fieldset className={box}>
          <legend className={cn(legend, "float-left mb-1 w-full")}>Lead và giới hạn</legend>
          <div className="flex flex-col gap-2">
            <span className="text-[14px] font-semibold">CLI lập plan</span>
            <ChoiceCards name="lead" value={leadCli} onChange={setLead} items={CliKind.options.map((cli) => {
              const q = status?.queues.find((x) => x.cli === cli);
              return { id: cli, title: cli, hint: !q ? "…" : q.paused ? "Đang tạm dừng" : q.running ? `Đang chạy ${q.running}/${q.capacity}` : "Đang rảnh" };
            })} />
            <span className="text-[13px] text-ink-2">Lead chỉ đọc repo và đề xuất plan, không sửa code. Không task nào chạy khi bạn chưa duyệt plan.</span>
          </div>
          <div className="max-w-[240px]">
            <Field id="np-par" label="Số task chạy cùng lúc"><Input id="np-par" name="maxParallelTasks" type="number" required min={1} max={32} defaultValue={4} className="h-11 rounded-xl" /></Field>
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" disabled={busy}>{busy ? "Đang gửi…" : "Gửi cho Lead lập plan"}</Button>
          <span className="text-[13px] text-ink-2">Lead thường mất 2 đến 5 phút.</span>
        </div>
        <ActionError message={error} />
      </form>

      <aside className="flex max-w-[420px] flex-[1_1_300px] flex-col gap-6 lg:sticky lg:top-[88px]">
        <section className="elevated rounded-2xl bg-card p-5">
          <h2 className="title mb-3 text-[18px] font-semibold">Sau khi gửi</h2>
          <ol className="flex flex-col gap-3.5">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="grid grid-cols-[28px_1fr] gap-2.5 leading-snug">
                <span className="flex size-[26px] items-center justify-center rounded-full border-2 border-ink/20 bg-card text-[13px] font-semibold">{i + 1}</span>
                <span><span className="block font-semibold">{title}</span><span className="text-[13px] text-ink-2">{text}</span></span>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}
