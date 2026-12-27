"use client";

import { Segmented } from "@/components/segmented";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type GithubDraft = { create: boolean; repo: string };

/** Which GitHub repository a project uses: shared by the new-project form and the board. */
export function GithubFields({ value, onChange }: { value: GithubDraft; onChange: (v: GithubDraft) => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Segmented label="Repo GitHub" value={value.create ? "new" : "existing"} onChange={(v) => onChange({ ...value, create: v === "new" })}
        items={[{ value: "new", label: "Tạo repo riêng tư mới" }, { value: "existing", label: "Dùng repo có sẵn" }]} />
      <div className="flex w-full flex-col gap-1.5">
        <Label htmlFor="github-repo" className="text-[15px] font-semibold">Tên repo trên GitHub</Label>
        <Input id="github-repo" required maxLength={200} spellCheck={false} value={value.repo} onChange={(e) => onChange({ ...value, repo: e.target.value })}
          placeholder={value.create ? "cua-hang-sach" : "ten-tai-khoan/cua-hang-sach"} className="h-11 rounded-xl font-mono text-[13.5px]" />
        <span className="text-[14px] text-ink-2">Nhánh gốc được đẩy lên khi kết nối. Sau đó mỗi task có một nhánh và một pull request. Dùng tài khoản đã đăng nhập bằng <code>gh auth login</code>.</span>
      </div>
    </div>
  );
}
