import { requireCommissioner } from '@/lib/auth';
import { EXPORTS, exportCsv, type ExportKind } from '@/lib/recordsExport';

export const dynamic = 'force-dynamic';

/** Commissioner download: /admin/export/points (scores, matches, cups, players) as a spreadsheet file. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  await requireCommissioner();
  const { kind } = await params;
  if (!(EXPORTS as readonly string[]).includes(kind)) return new Response('Not found', { status: 404 });
  const csv = await exportCsv(kind as ExportKind);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="hgt-${kind}-${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
