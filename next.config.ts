import type { NextConfig } from "next";

/**
 * ARTHA is a fully static, server-less PWA. `output: "export"` produces a
 * self-contained `out/` directory that can be hosted on any static host or
 * opened from local storage. There is deliberately no server runtime: every
 * financial calculation happens on the device.
 */
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // The AI runtimes are bundled separately into dedicated worker files
  // (scripts/build-workers.mjs) so they never enter the main app shell.
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"]
  }
};

export default nextConfig;
