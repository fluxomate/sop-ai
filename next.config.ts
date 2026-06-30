import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These packages rely on node internals / dynamic requires and must not be
  // bundled by Turbopack — keep them external to the server build.
  serverExternalPackages: ["@xenova/transformers", "unpdf", "mammoth"],
};

export default nextConfig;
