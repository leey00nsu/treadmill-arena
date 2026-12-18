import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  // Keep runtime page metadata inside the initial head for browsers and crawlers.
  htmlLimitedBots: /.*/,
  async rewrites() {
    return [{ source: "/props/base/:file", destination: "/racers/base/:file" }];
  },
  experimental: {
    agentUpgrade: false,
  },
};

export default config;
