import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import TeeSheetView from '@/components/TeeSheetView';
import { watchOpen } from '@/lib/watch';
import WatchClosed from '../../WatchClosed';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tee sheet · Huntsville Golf Tour', robots: { index: false, follow: false } };

/** Spectators' tee sheet (no sign-in). */
export default async function WatchTeeSheet({ params }: { params: Promise<{ id: string }> }) {
  if (!(await watchOpen())) return <WatchClosed />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return <TeeSheetView supabase={createAdminClient() as never} id={id} meId={null} backHref={`/watch/${id}`} photos={false} />;
}
