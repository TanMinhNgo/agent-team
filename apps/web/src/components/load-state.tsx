"use client";

import { Button } from "@/components/ui/button";
import { refresh, type ApiError } from "@/lib/api";
import { PageSkeleton } from "./page-skeleton";

/** Shown until the first good response: a skeleton, or what went wrong and how to retry. */
export function LoadState({ error }: { error?: ApiError }) {
  if (!error) return <PageSkeleton />;
  return (
    <div role="alert" className="m-6 flex max-w-[60ch] flex-col items-start gap-3 rounded-2xl bg-card p-5 ring-1 ring-st-red lg:m-8">
      <p className="font-semibold">{error.code === "NOT_FOUND" || error.code === "VALIDATION_ERROR" ? "Không tìm thấy trang này" : "Chưa tải được dữ liệu"}</p>
      <p className="text-ink-2">{error.message}</p>
      <Button className="h-11 rounded-xl px-4 text-[15px]" onClick={refresh}>Thử lại</Button>
    </div>
  );
}

export function ActionError({ message }: { message?: string }) {
  return message ? <p role="alert" className="rounded-xl bg-st-red/8 px-3 py-2 text-[14px] leading-snug text-st-red-ink">{message}</p> : null;
}
