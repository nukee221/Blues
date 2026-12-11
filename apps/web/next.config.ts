import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@hgt/scoring'],
  // The tab bar loads its pages in the background (prefetch); a copy is used for 30 seconds, then fetched fresh.
  experimental: { staleTimes: { static: 30 } },
};

export default nextConfig;
