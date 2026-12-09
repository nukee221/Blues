import { requireUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { exportCasualRound } from '@/lib/roundExportServer';
import { fileName, roundText, toCsv } from '@/lib/roundExport';
import { exportParams, exportResponse } from '@/lib/exportResponse';

export const dynamic = 'force-dynamic';

/** Export one everyday round I'm in: ?format=text|csv&who=me|group&download=1. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { player } = await requireUser();
  const { id } = await params;
  const { format, group, download } = exportParams(req);
  const r = await exportCasualRound(createAdminClient(), id, player.id, group ? 'group' : 'me');
  if (!r) return new Response('Not found', { status: 404 });
  return exportResponse(format === 'csv' ? toCsv([r]) : roundText(r), format, fileName(r.date, r.course, format === 'csv' ? 'csv' : 'txt'), download);
}
