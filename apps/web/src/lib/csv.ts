/** Spreadsheet (CSV) text: quotes a cell only when it needs it; numbers as written; null/undefined as empty. Pure. */
export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const cell = (v: string | number | boolean | null | undefined) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    // A leading = + - @ would run as a formula in a spreadsheet: keep it text.
    // Also a tab or return in front, or spaces before one of them.
    const safe = typeof v === 'string' && (/^[\t\r]/.test(s) || /^\s*[=+\-@]/.test(s)) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  // A byte-order mark so Excel reads names with accents correctly.
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
