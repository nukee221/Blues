import { NextResponse } from 'next/server';
import { appConfigFromEnv } from '@/lib/appVersion';

/** The store apps' version check (lib/appVersion.ts). Public; holds no personal data. */
export function GET() {
  return NextResponse.json(appConfigFromEnv(process.env), { headers: { 'Cache-Control': 'no-store' } });
}
