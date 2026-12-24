import type { Metadata } from "next";
import { Suspense } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Team",
  description: "Điều phối các coding agent CLI trên máy của bạn",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className="h-full">
      <body className="min-h-full">
        <Providers>
          <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)]">
            {/* The sidebar reads the URL, which is unknown while a page is prerendered. */}
            <Suspense fallback={<div className="material min-h-24 border-hair lg:border-r" />}><AppSidebar /></Suspense>
            <div className="min-w-0">{children}</div>
          </div>
        </Providers>
      </body>
    </html>
  );
}
