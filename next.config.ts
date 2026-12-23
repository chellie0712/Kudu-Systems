import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Download PDF runs a headless Chrome; keep it out of the bundle and ship its binary.
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
  outputFileTracingIncludes: { "/api/pdf": ["./node_modules/@sparticuz/chromium/bin/**"] },
  experimental: {
    // Signatures are sent as PNG data URLs with the form; photos upload separately.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
