import type { NextConfig } from "next";

const config: NextConfig = {
  // Hanya image Docker yang memakai standalone; `next start` lokal tetap jalan.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  images: { unoptimized: true },
  devIndicators: false,
  turbopack: { root: process.cwd() },
};

export default config;
