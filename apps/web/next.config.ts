import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  // CPU speech synthesis may take several minutes for a long interview reply.
  experimental: { proxyTimeout: 660_000 },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8000"}/:path*`,
      },
    ];
  },
};
export default config;
