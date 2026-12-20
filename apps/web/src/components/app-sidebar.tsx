"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { projects } from "@/lib/mock";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/projects/bookshop", label: "Bảng điều phối", match: (p: string) => p.startsWith("/projects/") && !p.startsWith("/projects/new") },
  { href: "/projects/new", label: "Tạo dự án", match: (p: string) => p === "/projects/new" },
  { href: "/settings", label: "Cấu hình", match: (p: string) => p.startsWith("/settings") },
];

function NavLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-10 items-center rounded-[10px] px-3 text-[15px] transition-transform active:scale-[0.97] motion-reduce:active:scale-100",
        active ? "font-semibold text-white" : "text-ink hover:bg-black/5",
      )}
    >
      {/* The selection pill glides to the new item instead of blinking. */}
      {active && <motion.span layoutId="nav-pill" transition={spring} className="absolute inset-0 rounded-[10px] bg-st-blue" />}
      <span className="relative">{children}</span>
    </Link>
  );
}

export function AppSidebar() {
  const path = usePathname();
  const projectId = path.match(/^\/projects\/([^/]+)/)?.[1];

  return (
    <nav aria-label="Điều hướng" className="material flex flex-col gap-0.5 border-hair p-4 lg:sticky lg:top-0 lg:h-screen lg:border-r">
      <p className="title text-[19px] font-bold">Agent Team</p>
      <p className="mb-3 text-[13px] text-ink-2">Chạy trên máy này, 4 CLI sẵn sàng</p>
      {NAV.map((n) => (
        <NavLink key={n.href} href={n.href} active={n.match(path)}>{n.label}</NavLink>
      ))}

      <p className="mt-5 mb-1 px-3 text-[13px] font-semibold text-ink-2">Dự án</p>
      {projects.map((p) => {
        const done = p.tasks.filter((t) => t.status === "done").length;
        const on = p.id === projectId;
        return (
          <Link
            key={p.id}
            href={`/projects/${p.id}`}
            aria-current={on ? "true" : undefined}
            className={cn("rounded-[10px] px-3 py-2 text-[15px] leading-snug transition-colors hover:bg-black/5", on && "bg-white/80 font-semibold shadow-sm")}
          >
            {p.name}
            <span className="block text-[13px] font-normal text-ink-2">
              {p.phase === "plan_review" ? "Chờ bạn duyệt plan" : `${done}/${p.tasks.length} task đã merge`}
            </span>
          </Link>
        );
      })}

      <div className="mt-auto hidden border-t border-hair pt-4 text-[13px] leading-relaxed text-ink-2 lg:block">
        <p className="font-semibold text-ink">Hạ tầng</p>
        <p>Postgres 17, cổng 5433</p>
        <p>Redis 7, 3 job trong hàng</p>
        <p>Worktree tại C:\agw</p>
      </div>
    </nav>
  );
}
