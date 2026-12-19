"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { keys, useSnapshot } from "@/hooks/use-north-star";
import { accessKey } from "@/lib/api/client";
import { sentence } from "@/lib/format";
import { useTabSession } from "@/stores/workspace";

export function AccountMenu() {
  const user = useSnapshot().data?.user;
  const { theme = "system", setTheme } = useTheme();
  const client = useQueryClient();
  const reset = useTabSession((s) => s.reset);
  const name = user?.id ?? "Signed out";
  const signOut = () => {
    accessKey.clear();
    reset(); // the next person on this tab must not see these drafts or runs
    void client.resetQueries({ queryKey: keys.all });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Account" />}>
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-navy text-xs font-semibold text-navy-text">{name.charAt(0).toUpperCase()}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block text-sm font-medium text-foreground wrap-anywhere">{name}</span>
            {user ? `${sentence(user.role)}${user.auth ? "" : ", no access key required"}` : "No workspace loaded"}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={(value: string) => setTheme(value)}>
          {["system", "light", "dark"].map((t) => <DropdownMenuRadioItem key={t} value={t}>{sentence(t)} theme</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {user?.auth ? <><DropdownMenuSeparator /><DropdownMenuItem onClick={signOut}>Sign out</DropdownMenuItem></> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
