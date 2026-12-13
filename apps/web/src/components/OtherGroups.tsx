'use client';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { sendReaction, sendTourReaction, tourNeighbours } from '@/actions/groupReactions';
import { NEEDLES, REACTION_EMOJI, REACTION_MAX } from '@/lib/groupReactions';
import type { OtherGroup, Reaction } from '@/lib/otherGroupsServer';
import type { ActionResult } from '@/lib/actionResult';
import { useT } from '@/components/LangProvider';

const reactionText = (r: Reaction) => r.emoji ?? `“${r.body}”`;
type Send = (to: string, x: { emoji?: string; body?: string }) => Promise<ActionResult<null>>;

/** The other groups out with yours (0084, 0085): a line per game, thru, the last hole, and a React button that opens the
 * emoji, needles and Write… (tucked away so many groups don't fill the screen; closes after sending). */
export function OtherGroups({ groups, send, onSent }: { groups: OtherGroup[]; send: Send; onSent?: () => void }) {
  const t = useT();
  if (!groups.length) return null;
  return (
    <section aria-labelledby="other-groups" className="row-card space-y-3 p-3" data-testid="other-groups">
      <h2 id="other-groups" className="eyebrow text-gold-400">{t("Other groups out today")}</h2>
      <ul className="space-y-3">
        {groups.map((g) => <Group key={g.id} g={g} send={send} onSent={onSent} />)}
      </ul>
    </section>
  );
}

function Group({ g, send, onSent }: { g: OtherGroup; send: Send; onSent?: () => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const [open, setOpen] = useState(false);
  const go = (x: { emoji?: string; body?: string }, label: string) => start(async () => {
    const r = await send(g.id, x);
    if (!r.ok) return setMsg(t(r.error));
    setMsg(t('Sent {what}', { what: label }));
    setText('');
    setWriting(false);
    setOpen(false);
    onSent?.();
  });
  return (
    <li className="space-y-2 rounded-lg border border-white/10 p-3" aria-label={`Group: ${g.label}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold text-white">{g.label}</p>
        <p className="shrink-0 text-sm text-silver-300">{g.finished ? t('Finished') : g.thru ? t('Thru {n}', { n: g.thru }) : t("Not started")}</p>
      </div>
      {g.lines.length > 0 && (
        <ul className="space-y-0.5 text-sm text-white" aria-label={t("Their games")}>
          {g.lines.map((l) => <li key={l}>{l}</li>)}
        </ul>
      )}
      {g.last && <p className="text-sm text-silver-300" data-testid="their-last-hole">{g.last}</p>}
      <button type="button" onClick={() => { setOpen((o) => !o); setMsg(null); }} aria-expanded={open} aria-controls={`react-${g.id}`}
        className="press min-h-[44px] w-full rounded-lg border border-gold-400/60 px-3 text-sm font-semibold text-gold-400">
        {open ? 'Close' : 'React'}
      </button>
      {open && (
      <div role="group" id={`react-${g.id}`} aria-label={`React to ${g.label}`} className="space-y-2">
        <div className="flex gap-1">
          {REACTION_EMOJI.map((e) => (
            <button key={e} type="button" disabled={pending} onClick={() => go({ emoji: e }, e)} aria-label={`Send ${e}`} className="press flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-white/20 text-2xl disabled:opacity-50">{e}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {NEEDLES.map((n) => (
            <button key={n} type="button" disabled={pending} onClick={() => go({ body: n }, `“${n}”`)} className="press min-h-[40px] rounded-full border border-white/20 px-3 text-sm text-white disabled:opacity-50">{n}</button>
          ))}
          <button type="button" onClick={() => setWriting((w) => !w)} aria-expanded={writing} className="press min-h-[40px] rounded-full border border-gold-400/60 px-3 text-sm text-gold-400">Write…</button>
        </div>
        {writing && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go({ body: text }, `“${text.trim()}”`); }}>
            <input aria-label={`Message to ${g.label}`} value={text} maxLength={REACTION_MAX} onChange={(e) => setText(e.target.value)} placeholder={t("Up to 60 characters")}
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-950 px-2 text-base text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
            <button type="submit" disabled={pending || !text.trim()} className="btn-gold min-h-[44px] px-4 disabled:opacity-50">{t("Send")}</button>
          </form>
        )}
      </div>
      )}
      {msg && <p role="status" className="text-sm text-silver-300">{msg}</p>}
    </li>
  );
}

/** Reactions other groups sent this one: a pop-up for each one this phone hasn't seen, and the list. */
export function GotReactions({ storeKey, reactions }: { storeKey: string; reactions: Reaction[] }) {
  const t = useT();
  const [toast, setToast] = useState<Reaction | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    const key = `hgt_reactions_${storeKey}`;
    let seen: string[] | null = null;
    try { seen = JSON.parse(window.localStorage.getItem(key) ?? 'null') as string[] | null; } catch { /* private mode */ }
    const fresh = seen ? reactions.filter((r) => !seen!.includes(r.id)) : [];
    try { window.localStorage.setItem(key, JSON.stringify(reactions.slice(0, 200).map((r) => r.id))); } catch { /* private mode */ }
    if (!fresh.length) return;
    setToast(fresh[0]!);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 5000);
  }, [storeKey, reactions]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  return (
    <>
      {toast && (
        <div role="status" data-testid="reaction-toast" className="fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] z-40 mx-auto max-w-md rounded-2xl border border-gold-400/50 bg-navy-900/95 px-4 py-3 text-white shadow-2xl backdrop-blur">
          <span className="font-semibold">{toast.from}</span>: <span className="text-lg">{reactionText(toast)}</span>
          {toast.hole ? <span className="text-silver-300"> on hole {toast.hole}</span> : null}
        </div>
      )}
      {reactions.length > 0 && (
        <section aria-labelledby="got-reactions" className="row-card space-y-2 p-3" data-testid="got-reactions">
          <h2 id="got-reactions" className="eyebrow text-gold-400">{t("From the other groups")}</h2>
          <ul className="divide-y divide-white/10">
            {reactions.map((r) => (
              <li key={r.id} className="flex min-h-[44px] items-center justify-between gap-3 py-1">
                <span><span className="font-semibold text-white">{r.from}</span> <span className={r.emoji ? 'text-xl' : 'text-white'}>{reactionText(r)}</span></span>
                <span className="shrink-0 text-sm text-silver-300">{r.hole ? `hole ${r.hole}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Everyday round: the page loads the groups; a reaction refreshes it. */
export function RoundOtherGroups({ roundId, groups, reactions }: { roundId: string; groups: OtherGroup[]; reactions: Reaction[] }) {
  const t = useT();
  const router = useRouter();
  const send = useCallback<Send>((to, x) => sendReaction(roundId, to, x), [roundId]);
  return (
    <>
      <GotReactions storeKey={roundId} reactions={reactions} />
      <OtherGroups groups={groups} send={send} onSent={() => router.refresh()} />
    </>
  );
}

/** Tour scorecard: loads the other groups in the round itself, now and every 30 seconds (none offline). */
export function TourOtherGroups({ code }: { code: string }) {
  const t = useT();
  const [data, setData] = useState<{ groups: OtherGroup[]; reactions: Reaction[] } | null>(null);
  const load = useCallback(() => { void tourNeighbours(code).then((r) => r.ok && setData(r.data)).catch(() => {}); }, [code]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [load]);
  const send = useCallback<Send>((to, x) => sendTourReaction(code, to, x), [code]);
  if (!data) return null;
  return (
    <div className="mt-4 space-y-3">
      <GotReactions storeKey={`group_${code}`} reactions={data.reactions} />
      <OtherGroups groups={data.groups} send={send} onSent={load} />
    </div>
  );
}
