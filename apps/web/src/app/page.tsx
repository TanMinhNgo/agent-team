"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadState } from "@/components/load-state";
import { Button } from "@/components/ui/button";
import { useProjects } from "@/lib/api";

/** Opens the newest project, or invites the first one. */
export default function Home() {
  const router = useRouter();
  const { data, error } = useProjects();
  const first = data?.[0]?.id;
  useEffect(() => { if (first) router.replace(`/projects/${first}`); }, [first, router]);

  if (!data || first) return <LoadState error={error} />;
  return (
    <main className="flex max-w-[60ch] flex-col items-start gap-4 p-6 lg:p-8">
      <h1 className="display font-heading text-[34px] font-bold">Chưa có dự án nào</h1>
      <p className="leading-relaxed text-ink-2">Mô tả thứ bạn muốn làm, Lead sẽ chia thành các task để bạn duyệt trước khi agent bắt đầu.</p>
      <Button asChild className="h-12 rounded-xl px-5 text-[15px]"><Link href="/projects/new">Tạo dự án đầu tiên</Link></Button>
    </main>
  );
}
