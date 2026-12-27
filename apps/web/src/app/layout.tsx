import type { Metadata } from "next";
import { Geist, JetBrains_Mono } from "next/font/google";
import { Suspense } from "react";
import { AppSidebar, MobileNav } from "@/components/app-sidebar";
import { TopBar } from "@/components/top-bar";
import { Providers } from "@/components/workspace";
import "./globals.css";

const geist = Geist({ subsets: ["latin", "vietnamese"], variable: "--font-geist" });
const mono = JetBrains_Mono({ subsets: ["latin", "vietnamese"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  title: "Agent Team",
  description: "Điều phối các coding agent CLI trên máy của bạn",
};

// Runs before the first paint, so a dark page never flashes light.
const THEME = `if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`h-full ${geist.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body className="min-h-full">
        <Providers>
          <div className="flex min-h-screen">
            {/* Navigation reads the URL, which is unknown while a page is prerendered. */}
            <Suspense fallback={<div className="hidden w-[68px] shrink-0 border-r bg-card md:block xl:w-[244px]" />}><AppSidebar /></Suspense>
            <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
              <Suspense fallback={<div className="h-14 border-b bg-card" />}><TopBar /></Suspense>
              <div className="min-w-0 flex-1">{children}</div>
            </div>
          </div>
          <Suspense><MobileNav /></Suspense>
        </Providers>
      </body>
    </html>
  );
}
