import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { OldLinks } from "@/components/layout/old-links";
import { Providers } from "@/components/layout/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "North Star: the operating system for AI agents", template: "%s | North Star" },
  description: "Discover, evaluate, orchestrate and monitor AI agents through one unified platform.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body>
        <Providers><OldLinks />{children}</Providers>
      </body>
    </html>
  );
}
