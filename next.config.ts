import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  async rewrites() {
    return [{ source: "/props/base/:file", destination: "/racers/base/:file" }];
  },
  experimental: {
    agentUpgrade: false,
  },
};

export default config;
