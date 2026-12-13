import type { MetadataRoute } from 'next';
import { APP_NAME } from '@/lib/brand';

/**
 * Home-screen install (Stephen, 2026-12-13, before the store apps): name, icon and colours. The store app wrappers
 * reuse the same icons (public/brand/app-icon-*.png, flag on navy). Served at /manifest.webmanifest, open without sign-in.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: 'Golf Format',
    description: 'Golf leagues, live scoring, standings and stats.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0a1838',
    theme_color: '#0a1838',
    icons: [
      { src: '/brand/app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
