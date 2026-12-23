import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is client-side, so the dashboard builds to plain files in out/ and can be served by
  // any static host (Cloudflare) with no server or functions to bill.
  output: "export",
};

export default nextConfig;
