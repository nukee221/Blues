'use client';
import { useEffect, useState } from 'react';
import { isNative, shareSheet } from '@/lib/native';

type Format = 'text' | 'csv';

/**
 * Export a round, or all my rounds, to a coach or an AI golf lab. Pick text (to paste into Claude or a message) or a
 * spreadsheet file, and for a round just me or the whole group. The export is fetched as the choices change, so Copy
 * and Share run straight from the tap (iPhone Safari needs that).
 */
export default function ExportPanel({ href, title, group, testId = 'export' }: { href: string; title: string; group?: boolean; testId?: string }) {
  const [format, setFormat] = useState<Format>('text');
  const [who, setWho] = useState<'me' | 'group'>('me');
  const [body, setBody] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const q = `format=${format}${group ? `&who=${who}` : ''}`;
  const url = `${href}?${q}`;
  useEffect(() => {
    let live = true;
    setBody(null);
    fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => live && setBody(t.replace(/^﻿/, '')))
      .catch(() => live && setMsg('Could not get the export. Try again.'));
    return () => { live = false; };
  }, [url]);

  const name = format === 'csv' ? 'golf-round.csv' : 'golf-round.txt';
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(isNative() || typeof navigator.share === 'function'), []);
  const copy = () => {
    if (!body) return;
    navigator.clipboard?.writeText(body).then(() => setMsg('Copied. Paste it into Claude, a text or an email.'), () => setMsg('Could not copy on this phone: use Download.'));
  };
  const share = () => {
    if (!body) return;
    // In the store apps: the phone's own share sheet (it takes the text; files need the browser's).
    if (isNative()) return void shareSheet({ title, text: body });
    const file = new File([body], name, { type: format === 'csv' ? 'text/csv' : 'text/plain' });
    const data: ShareData = format === 'csv' && navigator.canShare?.({ files: [file] }) ? { files: [file], title } : { text: body, title };
    navigator.share(data).then(() => setMsg(null), () => {});
  };
  const pill = (on: boolean) => `press min-h-[44px] flex-1 rounded-lg border-2 px-2 text-sm font-semibold ${on ? 'border-gold-400 bg-gold-400/15 text-white' : 'border-white/20 text-silver-300'}`;

  return (
    <details className="row-card p-3" data-testid={testId}>
      <summary className="min-h-[44px] cursor-pointer py-2 font-semibold text-gold-400">{title}</summary>
      <div className="space-y-3 pt-2">
        <p className="text-sm text-silver-300">Share with a coach, or paste into Claude (or any AI) for a breakdown of your game.</p>
        <div role="radiogroup" aria-label="Format" className="flex flex-wrap gap-2">
          <button type="button" role="radio" aria-checked={format === 'text'} className={pill(format === 'text')} onClick={() => setFormat('text')}>{format === 'text' ? '✓ ' : ''}Text for AI or coach</button>
          <button type="button" role="radio" aria-checked={format === 'csv'} className={pill(format === 'csv')} onClick={() => setFormat('csv')}>{format === 'csv' ? '✓ ' : ''}Spreadsheet (CSV)</button>
        </div>
        {group && (
          <div role="radiogroup" aria-label="Players" className="flex flex-wrap gap-2">
            <button type="button" role="radio" aria-checked={who === 'me'} className={pill(who === 'me')} onClick={() => setWho('me')}>{who === 'me' ? '✓ ' : ''}Just me</button>
            <button type="button" role="radio" aria-checked={who === 'group'} className={pill(who === 'group')} onClick={() => setWho('group')}>{who === 'group' ? '✓ ' : ''}Whole group</button>
          </div>
        )}
        {group && who === 'group' && <p className="text-xs text-silver-300">The others’ scores only: their putts, fairways and other stats stay private.</p>}
        <div className="flex flex-wrap gap-2">
          {format === 'text' && <button type="button" disabled={!body} onClick={copy} className="btn-gold min-h-[44px] flex-1 px-4 disabled:opacity-50">Copy</button>}
          {canShare && <button type="button" disabled={!body} onClick={share} className="press min-h-[44px] flex-1 rounded-lg border-2 border-gold-400/60 px-4 font-semibold text-gold-400 disabled:opacity-50">Share…</button>}
          <a href={`${url}&download=1`} download className="press inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border-2 border-white/20 px-4 font-semibold text-white">Download</a>
        </div>
        {format === 'text' && (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-2 text-xs text-silver-200" data-testid={`${testId}-preview`}>{body ?? 'Loading…'}</pre>
        )}
        {msg && <p role="status" className="text-sm text-silver-300">{msg}</p>}
      </div>
    </details>
  );
}
