import Link from "next/link";
import { Menu } from "lucide-react";
import { Mark } from "@/components/layout/brand";

const LINKS = [
  { href: "/#platform", label: "Platform" },
  { href: "/#how", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/documentation", label: "Documentation" },
];
const FOOTER = [
  { title: "Workspace", links: [{ href: "/marketplace", label: "Marketplace" }, { href: "/inspector", label: "Inspector" }, { href: "/listing-doctor", label: "Listing Doctor" }, { href: "/broker", label: "Broker" }] },
  { title: "Build", links: [{ href: "/developers", label: "API reference" }, { href: "/documentation", label: "Documentation" }, { href: "/inspector?tab=method", label: "Scoring method" }] },
];
const navLink = "rounded-sm text-muted-foreground hover:text-foreground";
const link = "rounded-sm text-ink-muted outline-ink-text! hover:text-ink-text";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col text-base">
      <a href="#main" className="absolute top-2 left-2 z-50 -translate-y-16 rounded-md bg-card px-4 py-2 font-medium focus:translate-y-0">Skip to content</a>
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 md:gap-8">
          <Link href="/" className="flex items-center gap-2.5 rounded-sm font-semibold whitespace-nowrap"><Mark />North Star</Link>
          <nav aria-label="Site" className="flex gap-6 text-[0.9375rem] max-md:hidden">{LINKS.map((l) => <Link key={l.href} href={l.href} className={navLink}>{l.label}</Link>)}</nav>
          <Link href="/overview" className="ml-auto rounded-md whitespace-nowrap bg-primary px-3.5 py-1.5 text-[0.9375rem] font-medium text-primary-foreground hover:bg-primary-hover">Open workspace</Link>
          <details className="group relative md:hidden">
            <summary aria-label="Menu" className="list-none rounded-md p-1.5 focus-visible:outline-2 [&::-webkit-details-marker]:hidden"><Menu aria-hidden className="size-5" /></summary>
            <nav aria-label="Site, small screens" className="absolute top-10 right-0 z-40 grid w-52 rounded-lg border bg-popover p-2">{LINKS.map((l) => <Link key={l.href} href={l.href} className={`${navLink} px-3 py-2`}>{l.label}</Link>)}</nav>
          </details>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="grow outline-none!">{children}</main>
      <footer className="bg-ink text-ink-text">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:grid-cols-[2fr_1fr_1fr]">
          <div className="grid content-start gap-2"><p className="flex items-center gap-2.5 font-semibold"><Mark />North Star</p><p className="max-w-xs text-[0.9375rem] text-ink-muted">The operating system for AI agents.</p></div>
          {FOOTER.map((group) => <nav key={group.title} aria-label={group.title} className="grid content-start gap-2 text-[0.9375rem]"><h2 className="font-semibold">{group.title}</h2>{group.links.map((l) => <Link key={l.href} href={l.href} className={`${link} w-fit`}>{l.label}</Link>)}</nav>)}
        </div>
      </footer>
    </div>
  );
}
