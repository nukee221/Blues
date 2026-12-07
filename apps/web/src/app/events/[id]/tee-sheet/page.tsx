import { requireTourPlayer } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import TeeSheetView from '@/components/TeeSheetView';

export const dynamic = 'force-dynamic';

/** The event's tee sheet for players (see TeeSheetView). */
export default async function TeeSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireTourPlayer();
  const { id } = await params;
  return <TeeSheetView supabase={await createServerClient()} id={id} meId={player.id} backHref={`/events/${id}`} />;
}
