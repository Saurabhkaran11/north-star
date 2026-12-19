"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { newAddress } from "@/lib/old-links";

/** Links saved from the earlier interface (/app#/…) carry their page after the #, which only the browser sees. */
export function OldLinks() {
  const router = useRouter();
  useEffect(() => {
    const to = newAddress(window.location.pathname, window.location.hash);
    if (to) router.replace(to);
  }, [router]);
  return null;
}
