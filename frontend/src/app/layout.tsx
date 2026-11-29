import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Sidebar } from "@/components/shell/Sidebar";
import { TopBar } from "@/components/shell/TopBar";
import { DataBootstrap } from "@/components/shell/DataBootstrap";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SUMATRA — Digital Twin & Accident Intelligence",
  description: "Internal engineering console. All data in V1 is simulated.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable} h-full antialiased`}>
      <body className="flex h-full overflow-hidden">
        <DataBootstrap />
        {/* usePathname suspends on dynamic routes under Cache Components */}
        <Suspense
          fallback={<div className="hidden w-56 shrink-0 border-r border-line bg-surface md:block" />}
        >
          <Sidebar />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={<div className="h-12 shrink-0 border-b border-line bg-surface" />}>
            <TopBar />
          </Suspense>
          <main className="min-h-0 flex-1 overflow-auto">{children}</main>
        </div>
      </body>
    </html>
  );
}
