"use client";

import { Bell, ChevronRight, Moon, Search, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { Pick } from "@/components/pick";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace";
import { crew } from "@/lib/crew";
import { navItems } from "@/lib/nav";
import { STATUS, TINT } from "@/lib/status";
import { cn } from "@/lib/utils";
import { clock, type Project } from "@/lib/view";

const scrim = "fixed inset-0 z-50 bg-[#10141f]/40 data-[state=open]:animate-in data-[state=open]:fade-in";

/** Everything the palette can open; an empty query lists screens and projects only. */
function commands(projects: Project[], query: string) {
  const all = [
    ...Object.values(navItems("/", projects[0]?.id)).map((n) => ({ label: n.label, kind: "Màn hình", href: n.href })),
    { label: "Tạo dự án mới", kind: "Lệnh", href: "/projects/new" },
    ...projects.map((p) => ({ label: p.name, kind: "Dự án", href: `/projects/${p.id}` })),
    ...projects.flatMap((p) => p.tasks.map((t) => ({ label: `${t.id} ${t.title}`, kind: `${p.name}, ${STATUS[t.status].label.toLowerCase()}`, href: `/projects/${p.id}/tasks/${t.uid}` }))),
  ];
  const q = query.trim().toLowerCase();
  return (q ? all.filter((c) => c.label.toLowerCase().includes(q)) : all.slice(0, 10 + projects.length)).slice(0, 14);
}

function Palette({ projects }: { projects: Project[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const hits = commands(projects, query);
  const change = (next: boolean) => { setOpen(next); setQuery(""); setAt(0); };
  const go = (href?: string) => { if (href) { change(false); router.push(href); } };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <Button variant="outline" size="sm" className="font-normal text-ink-2"><Search aria-hidden /><span className="max-sm:sr-only">Tìm kiếm</span><kbd className="rounded border bg-fill px-1 font-mono text-[11px] max-md:hidden">Ctrl K</kbd></Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={scrim} />
        <Dialog.Content aria-describedby={undefined} className="fixed top-[11vh] left-1/2 z-50 w-[min(600px,calc(100%-24px))] -translate-x-1/2 overflow-hidden rounded-[20px] border bg-card shadow-(--shadow-2) outline-none">
          <Dialog.Title className="sr-only">Tìm kiếm</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b px-4">
            <Search aria-hidden className="size-5 text-ink-2" />
            <input role="combobox" aria-expanded aria-controls="palette-hits" aria-activedescendant={hits[at] && `hit-${at}`} aria-label="Tìm màn hình, dự án hoặc task" placeholder="Tìm màn hình, dự án hoặc task"
              value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); go(hits[at]?.href); }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % (hits.length || 1)); }
              }}
              className="h-14 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-2" />
          </div>
          <ul id="palette-hits" role="listbox" aria-label="Kết quả" className="max-h-[380px] overflow-y-auto p-2">
            {hits.map((h, i) => (
              <li key={h.href + h.label} role="presentation">
                <button type="button" id={`hit-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseEnter={() => setAt(i)} onClick={() => go(h.href)}
                  className={cn("flex h-[42px] w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 text-left", i === at && "bg-fill")}>
                  <span className="min-w-0 flex-1 truncate">{h.label}</span><span className="max-w-[45%] truncate text-[12px] text-ink-2">{h.kind}</span>
                </button>
              </li>
            ))}
            {!hits.length && <li className="py-8 text-center text-ink-2">Không có kết quả cho “{query}”.</li>}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Notifications({ projects }: { projects: Project[] }) {
  const items = projects.flatMap((p) => p.feed.map((f) => ({ ...f, project: p }))).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 40);
  const [seen, setSeen] = useState(() => (typeof window === "undefined" ? "" : localStorage.getItem("notifications-seen") ?? ""));
  const unread = !!items[0] && items[0].ts > seen;
  const markSeen = () => { if (items[0]) { localStorage.setItem("notifications-seen", items[0].ts); setSeen(items[0].ts); } };
  const [open, setOpen] = useState(false);
  return (
    // Marked as read on close, so new items stay highlighted while the panel is open.
    <Dialog.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) markSeen(); }}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative max-sm:size-10" aria-label={unread ? "Thông báo, có mục mới" : "Thông báo"}>
          <Bell aria-hidden className="size-[18px]" />
          {unread && <span aria-hidden className="absolute top-1 right-1 size-2.5 rounded-full border-2 border-card bg-[#e11d48]" />}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={scrim} />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-3 right-3 z-50 flex w-[min(380px,calc(100%-24px))] flex-col rounded-[20px] border bg-card shadow-(--shadow-2) outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-right-10">
          <div className="flex items-center justify-between py-3.5 pr-3.5 pl-5">
            <Dialog.Title className="title text-[18px] font-semibold">Thông báo</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="sm">Đóng</Button></Dialog.Close>
          </div>
          <ul className="flex flex-col gap-0.5 overflow-y-auto px-2 pb-3">
            {items.map((n) => {
              const task = n.project.tasks.find((t) => t.uid === n.taskId);
              return (
                <li key={n.id}>
                  <Link href={task ? `/projects/${n.project.id}/tasks/${task.uid}` : `/projects/${n.project.id}`} onClick={() => { setOpen(false); markSeen(); }}
                    className="flex items-start gap-2.5 rounded-xl px-3 py-2.5 hover:bg-fill">
                    <span aria-hidden className={cn("mt-1.5 size-2.5 shrink-0 rounded-full bg-(--c)", TINT[n.tone])} />
                    <span className="min-w-0 flex-1"><span className={cn("block break-words", n.ts > seen && "font-semibold")}>{task && `${task.id}: `}{n.text}</span><span className="text-[12px] text-ink-2">{n.project.name}, {clock(n.ts)}</span></span>
                  </Link>
                </li>
              );
            })}
            {!items.length && <li className="px-4 py-10 text-center text-ink-2">Chưa có thông báo.</li>}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ThemeToggle() {
  const flip = () => localStorage.setItem("theme", document.documentElement.classList.toggle("dark") ? "dark" : "light");
  return <Button variant="ghost" size="icon-sm" className="max-sm:size-10" aria-label="Đổi giao diện sáng hoặc tối" onClick={flip}><Moon aria-hidden className="dark:hidden" /><Sun aria-hidden className="hidden dark:block" /></Button>;
}

export function TopBar() {
  const path = usePathname();
  const router = useRouter();
  const { projects = [] } = useWorkspace();
  const nav = Object.values(navItems(path, projects[0]?.id));
  const project = projects.find((p) => path.startsWith(`/projects/${p.id}`));
  const active = crew(projects).filter((m) => m.jobs.length).length;
  // Two projects may share a name, but the picker needs distinct entries.
  const label = (p: Project) => (projects.filter((x) => x.name === p.name).length > 1 ? `${p.name} (${p.id.slice(0, 4)})` : p.name);
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-card px-3 sm:px-4">
      <p className="flex min-w-0 items-center gap-1.5">
        <Link href="/" className="text-[13px] text-ink-2 hover:text-ink max-lg:hidden">Agent Team</Link><ChevronRight aria-hidden className="size-3.5 text-ink-2 max-lg:hidden" />
        <span className="truncate font-semibold">{nav.find((n) => n.on(path))?.label}</span>
      </p>
      <span className="flex-1" />
      {project && <div className="w-[150px] max-sm:hidden"><Pick label="Dự án đang mở" value={label(project)} options={projects.map(label)} onChange={(v) => { const p = projects.find((x) => label(x) === v); if (p) router.push(`/projects/${p.id}`); }} /></div>}
      <Palette projects={projects} />
      <Button asChild variant="ghost" size="sm" className="max-lg:hidden"><Link href="/team"><span aria-hidden className={cn("size-[7px] rounded-full", active ? "lamp-live bg-st-green" : "bg-st-off")} />{active} đang làm</Link></Button>
      <ThemeToggle />
      <Notifications projects={projects} />
    </header>
  );
}
