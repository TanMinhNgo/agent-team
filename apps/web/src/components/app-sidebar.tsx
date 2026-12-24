"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useProjects, useStatus } from "@/lib/api";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Bảng điều phối", match: (p: string) => p === "/" || (p.startsWith("/projects/") && p !== "/projects/new") },
  { href: "/projects/new", label: "Tạo dự án", match: (p: string) => p === "/projects/new" },
  { href: "/settings", label: "Cấu hình", match: (p: string) => p.startsWith("/settings") },
];

function NavLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-[10px] px-3 text-[15px] transition-transform active:scale-[0.97] motion-reduce:active:scale-100",
        active ? "font-semibold text-white" : "text-ink hover:bg-black/5",
      )}
    >
      {/* The selection pill glides to the new item instead of blinking. */}
      {active && <motion.span layoutId="nav-pill" transition={spring} className="absolute inset-0 rounded-[10px] bg-st-blue" />}
      <span className="relative">{children}</span>
    </Link>
  );
}

/** Sidebar on large screens; a compact sticky bar with a scrollable row on phones and tablets. */
export function AppSidebar() {
  const path = usePathname();
  const { data: projects = [], error } = useProjects();
  const { data: status } = useStatus();
  const projectId = path.match(/^\/projects\/([^/]+)/)?.[1];

  return (
    <nav aria-label="Điều hướng"
      className="material sticky top-0 z-30 flex flex-col gap-2 border-b border-hair px-4 py-3 lg:h-screen lg:gap-0.5 lg:border-r lg:border-b-0 lg:p-4">
      <div>
        <p className="title text-[19px] font-bold">Agent Team</p>
        <p className="hidden text-[13px] text-ink-2 lg:mb-3 lg:block">Chạy trên máy này</p>
      </div>

      <div className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
        {NAV.map((n) => <NavLink key={n.href} href={n.href} active={n.match(path)}>{n.label}</NavLink>)}

        <span aria-hidden className="mx-1 my-2 w-px shrink-0 bg-black/10 lg:hidden" />
        <p className="mt-5 mb-1 hidden px-3 text-[13px] font-semibold text-ink-2 lg:block">Dự án</p>
        {projects.map((p) => {
          const total = Object.values(p.counts).reduce((a, b) => a + b, 0);
          const on = p.id === projectId;
          return (
            <Link
              key={p.id}
              href={`/projects/${p.id}`}
              aria-current={on ? "true" : undefined}
              className={cn("flex min-h-10 shrink-0 flex-col justify-center whitespace-nowrap rounded-[10px] px-3 text-[15px] leading-snug transition-colors hover:bg-black/5 lg:whitespace-normal lg:py-2",
                on && "bg-white/80 font-semibold shadow-sm")}
            >
              {p.name}
              <span className="hidden text-[13px] font-normal text-ink-2 lg:block">
                {p.phase === "planning" ? "Lead đang lập plan" : p.phase === "plan_review" ? "Chờ bạn duyệt plan" : `${p.counts.done}/${total} task đã merge`}
              </span>
            </Link>
          );
        })}
      </div>

      <div className="mt-auto hidden border-t border-hair pt-4 text-[13px] leading-relaxed text-ink-2 lg:block">
        <p className="font-semibold text-ink">Hạ tầng</p>
        {error ? <p className="text-st-red-ink">Chưa kết nối được server</p> : (
          [["Postgres", status?.postgres], ["Redis", status?.redis]].map(([name, state]) => (
            <p key={name} className="flex items-center gap-2">
              <span aria-hidden className={cn("size-2 rounded-full", state === "up" ? "bg-st-green" : state === "down" ? "bg-st-red" : "bg-st-off")} />
              {name} {state === "up" ? "đang chạy" : state === "down" ? "không phản hồi" : "đang kiểm tra"}
            </p>
          ))
        )}
      </div>
    </nav>
  );
}
