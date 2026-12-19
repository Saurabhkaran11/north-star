"use client";

import { Menu } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorState, Loading } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useSnapshot } from "@/hooks/use-north-star";
import { ApiError } from "@/lib/api/client";
import { usePreferences, useTabSession } from "@/stores/workspace";
import { AccountMenu } from "./account-menu";
import { Mark } from "./brand";
import { Breadcrumbs } from "./breadcrumbs";
import { CommandPalette } from "./command-palette";
import { Notifications } from "./notifications";
import { RunWatcher } from "./run-watcher";
import { NavLinks, Sidebar } from "./sidebar";
import { SignIn } from "./sign-in";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const ready = useTabSession((s) => s.ready);
  // Browser storage is read after the first paint, so the server and browser render the same page.
  useEffect(() => {
    void usePreferences.persist.rehydrate();
    void useTabSession.persist.rehydrate();
    useTabSession.setState({ ready: true });
  }, []);
  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="absolute top-2 left-2 z-50 -translate-y-16 rounded-md bg-card px-4 py-2 font-medium focus:translate-y-0">Skip to content</a>
      <Sidebar />
      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="gap-5 border-sidebar-border bg-sidebar p-3 text-sidebar-foreground data-[side=left]:w-64">
          <SheetTitle className="flex h-9 items-center gap-2.5 px-2.5 text-sidebar-accent-foreground"><Mark />North Star</SheetTitle>
          <SheetDescription className="sr-only">Pages of the workspace</SheetDescription>
          <NavLinks onNavigate={() => setMenu(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 grow flex-col">
        <header data-no-print className="sticky top-0 z-30 flex h-13 items-center gap-2 border-b bg-background px-4 lg:px-6">
          <Button variant="ghost" size="icon" aria-label="Open navigation" className="lg:hidden" onClick={() => setMenu(true)}><Menu aria-hidden /></Button>
          <Breadcrumbs />
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Mode />
            <CommandPalette />
            <Notifications />
            <AccountMenu />
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] content-start gap-5 p-4 outline-none! lg:p-6">
          <Gate ready={ready}>{children}</Gate>
        </main>
      </div>
    </div>
  );
}

function Mode() {
  const mode = useSnapshot().data?.mode;
  if (!mode) return null;
  return mode === "demo"
    ? <span title="Sample agents, graded by an offline stand-in. Not real marketplace results." className="rounded-md bg-warn-soft px-2 py-1 text-xs font-medium whitespace-nowrap text-warn-text">Demo data</span>
    : <span className="rounded-md bg-ok-soft px-2 py-1 text-xs font-medium whitespace-nowrap text-ok-text">Live agents</span>;
}

/** Pages render once the workspace has loaded, so none of them has to handle "not signed in". */
function Gate({ ready, children }: { ready: boolean; children: React.ReactNode }) {
  const { data, error, refetch } = useSnapshot();
  if (error instanceof ApiError && error.needsSignIn) return <SignIn error={error} />;
  if (data && ready) {
    return (
      <>
        {error ? <p role="alert" className="rounded-lg bg-warn-soft px-4 py-2.5 text-warn-text">Not connected. Showing the last data received; retrying.</p> : null}
        <RunWatcher />
        {children}
      </>
    );
  }
  if (error) return <><h1 className="text-2xl font-semibold tracking-tight">North Star is not reachable</h1><ErrorState error={error} onRetry={() => void refetch()} /></>;
  return <Loading rows={6} label="Loading the workspace" />;
}
