import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    staleTimes: {
      // Keep recently visited dynamic route segments mounted in the client router.
      dynamic: 30,
    },
  },
};

export default nextConfig;
