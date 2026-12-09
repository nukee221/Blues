import type { ExportFormat } from '@/lib/roundExport';

/** The export as a file (download=1) or as text the page copies or shares. */
export function exportResponse(body: string, format: ExportFormat, name: string, download: boolean): Response {
  return new Response(format === 'csv' ? `﻿${body}` : body, {
    headers: {
      'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
      ...(download ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}),
      'Cache-Control': 'no-store',
    },
  });
}

export const exportParams = (req: Request) => {
  const q = new URL(req.url).searchParams;
  return { format: (q.get('format') === 'csv' ? 'csv' : 'text') as ExportFormat, group: q.get('who') === 'group', download: q.get('download') === '1' };
};
