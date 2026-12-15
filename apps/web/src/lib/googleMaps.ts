'use client';
/**
 * Google aerial photos for the players' hole map outside the US (Stephen, 2026-12-15). Off until Vercel env has
 * NEXT_PUBLIC_GOOGLE_MAPS_KEY: a browser key Google lets the website show (locked in Google Cloud to this website and to
 * the Map Tiles API only). The session token is kept on the phone until it runs out (about two weeks, Google's own
 * advice: one session serves many tiles). Nothing about the player is sent; the phone asks Google for the tiles itself.
 */
import type { GoogleSession } from '@/lib/mapImagery';

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? '';
const STORE = 'gfc-google-tiles';
let asking: Promise<GoogleSession | null> | null = null;

export const googlePhotosOn = () => KEY !== '';

export function googleSession(): Promise<GoogleSession | null> {
  if (!KEY) return Promise.resolve(null);
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { session: string; expiry: number } | null;
    if (kept && kept.expiry * 1000 > Date.now() + 3600_000) return Promise.resolve({ session: kept.session, key: KEY });
  } catch { /* nothing kept */ }
  asking ??= fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(KEY)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'satellite', language: 'en-US', region: 'US' }),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const j = (await r.json()) as { session?: string; expiry?: string };
      if (!j.session) return null;
      try { localStorage.setItem(STORE, JSON.stringify({ session: j.session, expiry: Number(j.expiry) })); } catch { /* private mode */ }
      return { session: j.session, key: KEY };
    })
    .catch(() => null)
    .finally(() => { asking = null; });
  return asking;
}

/** The credit Google asks to be shown with its photos of this view ("Imagery ©2026 …"). */
export async function googleCopyright(g: GoogleSession, sw: { lat: number; lon: number }, ne: { lat: number; lon: number }, zoom: number): Promise<string> {
  const q = new URLSearchParams({ session: g.session, key: g.key, zoom: String(zoom), north: String(ne.lat), south: String(sw.lat), east: String(ne.lon), west: String(sw.lon) });
  try {
    const r = await fetch(`https://tile.googleapis.com/tile/v1/viewport?${q}`);
    return r.ok ? (((await r.json()) as { copyright?: string }).copyright ?? '') : '';
  } catch {
    return '';
  }
}
