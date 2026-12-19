import type { NextConfig } from "next";

/** Where the existing Python server listens. Read when the app starts in dev and at build time. */
const backend = (process.env.NORTHSTAR_API_URL ?? "http://127.0.0.1:8200").replace(/\/$/, "");

const nextConfig: NextConfig = {
  turbopack: {
    root: import.meta.dirname,
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  // The browser only ever talks to this origin. The Python server has no CORS support and checks
  // the Origin header on writes, so that header is passed through untouched: add this app's
  // origin to NORTHSTAR_ALLOWED_ORIGINS on the Python server.
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      { source: "/healthz", destination: `${backend}/healthz` },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
