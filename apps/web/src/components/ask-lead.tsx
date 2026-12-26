"use client";

import { useState } from "react";
import { ActionError } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, useAction } from "@/lib/api";

export function AskLead({ projectId, onSent, onCancel }: { projectId: string; onSent?: () => void; onCancel?: () => void }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <form className="flex w-full flex-col gap-2.5" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.askLead(projectId, note.trim()))) onSent?.(); }}>
      <Label htmlFor="ask-lead" className="text-[15px] font-semibold">Lead cần làm khác đi điều gì? (không bắt buộc)</Label>
      <Textarea id="ask-lead" rows={3} autoFocus={!!onCancel} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className="rounded-xl bg-white text-[15px] leading-relaxed" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy} className="h-11 rounded-xl px-4 text-[15px]">{busy ? "Đang gửi…" : "Yêu cầu Lead lập lại"}</Button>
        {onCancel && <Button type="button" variant="outline" className="h-11 rounded-xl px-4 text-[15px]" onClick={onCancel}>Huỷ</Button>}
      </div>
      <ActionError message={error} />
    </form>
  );
}
