import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, ".."),
  // The owner decides on upgrades, so Next.js doesn't add its own upgrade instructions to AGENTS.md
  experimental: { agentUpgrade: false },
};

export default nextConfig;
