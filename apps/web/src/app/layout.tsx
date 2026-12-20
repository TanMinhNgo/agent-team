import type { Metadata } from "next";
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
            <AppSidebar />
            <div className="min-w-0">{children}</div>
          </div>
        </Providers>
      </body>
    </html>
  );
}
