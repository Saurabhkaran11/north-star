const PAGES: Record<string, string> = {
  overview: "/overview", marketplace: "/marketplace", agents: "/agents", compare: "/agents/compare",
  inspector: "/inspector", doctor: "/listing-doctor", broker: "/broker", analytics: "/analytics",
  developers: "/developers", admin: "/administration",
};

/** Where a link of the earlier interface now lives, or null if this is not one. */
export function newAddress(path: string, hash: string): string | null {
  if (path !== "/app" && !hash.startsWith("#/")) return null;
  const [route, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const [key = "", a, b] = route.split("/").filter(Boolean);
  const page = PAGES[key] ?? "/overview";
  const search = query ? `?${query}` : "";
  if (key === "agents" && a) return `/agents/${a}${search}`;
  if (key === "broker" && a === "job" && b) return `/broker/jobs/${b}${search}`;
  if (a) {
    const tab = key === "inspector" || key === "doctor" || key === "broker" || key === "admin" ? a : "";
    if (tab) return `${page}?tab=${tab}${query ? `&${query}` : ""}`;
  }
  return page + search;
}
