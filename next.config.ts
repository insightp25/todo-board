import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the project root: stray lockfiles in the home directory otherwise
  // confuse workspace root inference.
  turbopack: { root: process.cwd() },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
