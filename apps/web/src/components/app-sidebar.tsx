"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWorkspace } from "@/components/workspace";
import { Button } from "@/components/ui/button";
import { useStatus } from "@/lib/api";
import { inbox } from "@/lib/inbox";
import { navItems, type NavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";

function Count({ n, className }: { n: number; className?: string }) {
  return n ? <span aria-label={`${n} việc chờ bạn`} className={cn("soft c-amber grid h-[19px] min-w-[19px] place-items-center rounded-full px-1.5 text-[11.5px] font-semibold", className)}>{n}</span> : null;
}

function useNav() {
  const path = usePathname();
  const { projects = [], error } = useWorkspace();
  return { path, error, nav: navItems(path, projects[0]?.id), waiting: inbox(projects).length };
}

/** Full sidebar on wide screens, an icon rail on medium ones; phones get MobileNav. */
export function AppSidebar() {
  const { path, error, nav, waiting } = useNav();
  const { data: status } = useStatus();
  const down = !!error || status?.postgres === "down" || status?.redis === "down";
  const infra = error ? "Mất kết nối server" : !status ? "Đang kiểm tra" : down ? "Hạ tầng có lỗi" : "Postgres và Redis chạy tốt";

  const link = (item: NavItem) => {
    const on = item.on(path);
    return (
      <Link key={item.label} href={item.href} title={item.label} aria-current={on ? "page" : undefined}
        className={cn("flex h-[34px] items-center justify-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors xl:justify-start",
          on ? "bg-pri-soft font-semibold text-pri-ink" : "font-medium text-ink-2 hover:bg-fill hover:text-ink")}>
        <item.icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.9} />
        <span className="sr-only flex-1 xl:not-sr-only xl:truncate">{item.label}</span>
        {item === nav.approvals && <Count n={waiting} className="max-xl:hidden" />}
      </Link>
    );
  };
  const group = (name: string, items: NavItem[]) => (
    <div className="flex flex-col gap-0.5">
      <p className="hidden px-2.5 pt-3 pb-1 text-[12px] font-medium text-ink-2 xl:block">{name}</p>
      {items.map(link)}
    </div>
  );

  return (
    <nav aria-label="Điều hướng" className="sticky top-0 z-30 hidden h-screen w-[68px] shrink-0 flex-col border-r bg-card md:flex xl:w-[244px]">
      <Link href="/" className="flex h-14 shrink-0 items-center justify-center gap-2.5 px-3.5 xl:justify-start">
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden className="shrink-0">
          <rect width="32" height="32" rx="10" fill="#4F46E5" /><circle cx="16" cy="9.5" r="3.5" fill="#FFD466" /><circle cx="8.5" cy="21" r="3.5" fill="#7DD3FC" /><circle cx="23.5" cy="21" r="3.5" fill="#6EE7B7" />
          <path d="M14 13l-3.5 5M18 13l3.5 5M12.5 21h7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <span className="sr-only text-[16px] font-semibold tracking-tight xl:not-sr-only">Agent Team</span>
      </Link>
      <div className="px-3 pt-1 pb-2">
        <Button asChild className="w-full max-xl:px-0"><Link href="/projects/new"><Plus aria-hidden /><span className="sr-only xl:not-sr-only">Tạo dự án</span></Link></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2.5 [scrollbar-width:none]">
        {group("Làm việc", [nav.home, nav.team, nav.board, nav.approvals, nav.review])}
        {group("Xây dựng", [nav.projects])}
        {group("Theo dõi", [nav.runs, nav.analytics])}
      </div>
      <div className="flex flex-col gap-1 border-t px-3 py-2.5">
        <p title={infra} className="flex h-8 items-center justify-center gap-2.5 px-2.5 text-[12.5px] text-ink-2 xl:justify-start">
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", down ? "bg-st-red" : status ? "bg-st-green" : "bg-st-off")} />
          <span className="sr-only xl:not-sr-only xl:truncate">{infra}</span>
        </p>
        {link(nav.settings)}
      </div>
    </nav>
  );
}

export function MobileNav() {
  const { path, nav, waiting } = useNav();
  return (
    <nav aria-label="Điều hướng" className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-5 border-t bg-card md:hidden">
      {[nav.home, nav.team, nav.board, nav.approvals, nav.projects].map((item) => {
        const on = item.on(path);
        return (
          <Link key={item.label} href={item.href} aria-current={on ? "page" : undefined}
            className={cn("relative flex flex-col items-center justify-center gap-1 text-[11.5px] font-medium", on ? "text-pri-ink" : "text-ink-2")}>
            <item.icon aria-hidden className="size-5" strokeWidth={1.9} />{item.label}
            {item === nav.approvals && <Count n={waiting} className="absolute top-1.5 left-[calc(50%+6px)]" />}
          </Link>
        );
      })}
    </nav>
  );
}
