"use client";

import { useState } from "react";
import { GithubFields } from "@/components/github-fields";
import { ActionError } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { api, useAction } from "@/lib/api";

export function ConnectGithub({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [draft, setDraft] = useState({ create: true, repo: "" });
  return (
    <form className="flex max-w-[70ch] flex-col gap-4 rounded-2xl bg-card p-5 ring-2 ring-st-blue"
      onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.connectGithub(projectId, { ...draft, repo: draft.repo.trim() }))) onDone(); }}>
      <h2 className="title text-[19px] font-semibold">Kết nối GitHub</h2>
      <GithubFields value={draft} onChange={setDraft} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !draft.repo.trim()} className="h-11 rounded-xl px-4 text-[15px]">{busy ? "Đang đẩy code…" : draft.create ? "Tạo repo và đẩy code lên" : "Kết nối và đẩy code lên"}</Button>
        <Button type="button" variant="outline" disabled={busy} className="h-11 rounded-xl px-4 text-[15px]" onClick={onDone}>Huỷ</Button>
      </div>
      <ActionError message={error} />
    </form>
  );
}
