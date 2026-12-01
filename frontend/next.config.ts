import type { NextConfig } from "next";

// API calls go through the server-side proxy in src/app/api/v1/[...path]/route.ts,
// configured at runtime by SUMATRA_API_ORIGIN / SUMATRA_PROXY_SECRET (see docs/deployment.md).
// No API secrets live in browser code (PRD §16.1).
const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
