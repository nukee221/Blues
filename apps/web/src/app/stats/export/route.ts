import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { exportMyRounds } from '@/lib/roundExportServer';
import { roundsText, toCsv } from '@/lib/roundExport';
import { exportParams, exportResponse } from '@/lib/exportResponse';
import { formatHandicap } from '@/lib/handicapFormat';

export const dynamic = 'force-dynamic';

/** Export all my finished rounds (tour and everyday): ?format=text|csv&download=1. */
export async function GET(req: Request) {
  const { player } = await requireUser();
  const { format, download } = exportParams(req);
  const rounds = await exportMyRounds(createAdminClient(), player.id, player.name);
  const day = new Date().toISOString().slice(0, 10);
  const intro = [`Player: ${player.name}`, player.handicap_index !== null ? `Handicap: ${formatHandicap(Number(player.handicap_index))}${player.handicap_source ? ` (${player.handicap_source})` : ''}` : null].filter((x): x is string => !!x);
  return exportResponse(format === 'csv' ? toCsv(rounds) : roundsText(rounds, intro), format, `my-rounds-${day}.${format === 'csv' ? 'csv' : 'txt'}`, download);
}
