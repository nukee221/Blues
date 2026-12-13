import type { NextConfig } from 'next';

/**
 * Security headers on every page (Stephen, 2026-12-13: "make sure we are secure"). No page is meant to be shown inside
 * another site, so framing is refused (stops click-jacking). Location stays allowed for this site only (GPS, courses near me).
 */
const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

const nextConfig: NextConfig = {
  transpilePackages: ['@hgt/scoring'],
  // The tab bar loads its pages in the background (prefetch); a copy is used for 30 seconds, then fetched fresh.
  experimental: { staleTimes: { static: 30 } },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
