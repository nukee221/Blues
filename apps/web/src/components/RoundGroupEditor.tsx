'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addRoundPlayer, markLeftEarly, removeRoundPlayer, setRoundPlayerTee, undoLeftEarly } from '@/actions/roundPlayers';
import type { ActionResult } from '@/lib/actionResult';
import LeftEarly from '@/components/LeftEarly';
import { leftEarlyError } from '@/lib/leftEarlyText';
import type { CasualRoundView } from '@/lib/casualRoundServer';
import { useT } from '@/components/LangProvider';

const field = 'min-h-[48px] rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-white';

/** Who's in the group and which tee each plays from (0090). Anyone in the round can change it while it's being played; only its owner marks Left early (0120). */
export default function RoundGroupEditor({ view, me, scores }: { view: CasualRoundView; me: string; scores: Record<string, (number | null)[]> }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string; /** Shown on this player's row, not under the whole panel (off the screen on a phone). */ on?: string } | null>(null);
  const [who, setWho] = useState('');
  const [guest, setGuest] = useState('');
  const [newTee, setNewTee] = useState(view.teeId);
  const { tees, people, perPlayerTees } = view.edit;
  const full = view.players.length >= 5;
  const owner = view.createdBy === me;
  /** The player whose Left early question is open. */
  const [asking, setAsking] = useState<string | null>(null);
  const said = msg && <p role={msg.ok ? 'status' : 'alert'} data-testid="group-msg" className={`text-sm font-semibold ${msg.ok ? 'text-gold-400' : 'text-red-300'}`}>{msg.text}</p>;
  const left = (on: string, f: () => Promise<ActionResult<null>>, done: string) => start(async () => {
    const r = await f().catch(() => null);
    setMsg(!r ? { on, ok: false, text: t('Not saved: check your connection, then try again') } : r.ok ? { on, ok: true, text: done } : { on, ok: false, text: leftEarlyError(t, r) });
    if (r?.ok) setAsking(null);
    if (r) router.refresh();
  });
  const teeName = (id: string) => tees.find((t) => t.id === id)?.name ?? 'Tee';
  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => start(async () => {
    const r = await f();
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });

  return (
    <section aria-label={t("Edit group")} className="space-y-3 rounded-xl border-2 border-gold-400/60 bg-navy-950/60 p-3">
      <h2 className="eyebrow text-gold-400">{t("Who’s playing")}</h2>
      <ul className="divide-y divide-white/10">
        {view.players.map((p) => {
          const mine = p.playerId === me;
          const holesIn = new Set(view.holes.filter((_, i) => scores[p.id]?.[i] != null).map((h) => h.number));
          const n = holesIn.size;
          return (
            <li key={p.id} className="space-y-2 py-2" aria-label={p.name}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words font-semibold">{p.name}{mine ? ` (${t('you')})` : ''}{p.playerId ? '' : ` (${t('guest')})`}</span>
                {owner && view.leftEarlyReady && p.leftAfter === null && n > 0 && !holesIn.has(view.order.at(-1)!) && (
                  <button type="button" disabled={pending} aria-expanded={asking === p.id} aria-label={t('Left early: {name}', { name: p.name })} className="ml-auto min-h-[44px] shrink-0 rounded-lg border-2 border-white/30 px-3 text-sm font-semibold"
                    onClick={() => { setMsg(null); setAsking(asking === p.id ? null : p.id); }}>{t('Left early')}</button>
                )}
                {view.players.length > 1 && (
                  <button type="button" disabled={pending} className="min-h-[44px] shrink-0 rounded-lg border-2 border-brandred-500/70 px-3 text-sm font-semibold text-red-200" onClick={() => {
                    const ask = mine
                ? (n ? t(n === 1 ? 'Leave this round and your {n} score?' : 'Leave this round and your {n} scores?', { n }) : t('Leave this round?'))
                : (n ? t(n === 1 ? 'Remove {name} and their {n} score?' : 'Remove {name} and their {n} scores?', { name: p.name, n }) : t('Remove {name}?', { name: p.name }));
                    if (!window.confirm(ask)) return;
                    start(async () => {
                      const r = await removeRoundPlayer(view.id, p.id);
                      if (!r.ok) return setMsg({ ok: false, text: r.error });
                      if (mine) return router.push('/rounds');
                      setMsg({ ok: true, text: `${p.name} removed` });
                      router.refresh();
                    });
                  }}>{mine ? t('Leave') : t('Remove')}</button>
                )}
              </div>
              <LeftEarly player={p} order={view.order} scored={holesIn} owner={owner} pending={pending} open={asking === p.id} setOpen={(o) => { setMsg(null); setAsking(o ? p.id : null); }}
                onMark={(hole) => left(p.id, () => markLeftEarly(view.id, p.id, hole), t('{name}: left after hole {n}', { name: p.name, n: hole }))}
                onUndo={() => left(p.id, () => undoLeftEarly(view.id, p.id), t('{name} is back in the round', { name: p.name }))} />
              {msg?.on === p.id && said}
              {perPlayerTees && tees.length > 1 && (
                <label className="flex items-center gap-2 text-sm text-silver-300">
                  {t("Tees")}
                  <select aria-label={`${p.name}: tees`} disabled={pending} value={p.teeId ?? view.teeId} className={`${field} flex-1`}
                    onChange={(e) => {
                      const id = e.target.value;
                      run(() => setRoundPlayerTee(view.id, p.id, id), t('{name} now plays the {tee} tees', { name: p.name, tee: teeName(id) }));
                    }}>
                    {tees.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.rating.toFixed(1)}/{t.slope}</option>)}
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ul>

      {full ? <p className="text-sm text-silver-300">{t("The group is full (5 players).")}</p> : (
        <div className="space-y-2">
          <h3 className="eyebrow text-silver-300">{t("Add a player")}</h3>
          {perPlayerTees && tees.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-silver-300">
              {t("Plays from")}
              <select aria-label={t("New player’s tees")} value={newTee} onChange={(e) => setNewTee(e.target.value)} className={`${field} flex-1`}>
                {tees.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          {people.length > 0 && (
            <div className="flex gap-2">
              <select aria-label={t("Tour player to add")} value={who} onChange={(e) => setWho(e.target.value)} className={`${field} min-w-0 flex-1`}>
                <option value="">Tour player…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" disabled={!who || pending} className="min-h-[48px] rounded-lg bg-gold-400 px-4 font-bold text-navy-950 disabled:opacity-40" onClick={() => {
                const name = people.find((p) => p.id === who)?.name ?? 'Player';
                run(() => addRoundPlayer(view.id, { playerId: who, teeId: newTee }), `${name} added`);
                setWho('');
              }}>{t("Add")}</button>
            </div>
          )}
          <div className="flex gap-2">
            <input aria-label={t("Guest’s name")} placeholder={t("Guest’s name")} maxLength={60} value={guest} onChange={(e) => setGuest(e.target.value)} className={`${field} min-w-0 flex-1 px-3`} />
            <button type="button" disabled={!guest.trim() || pending} className="min-h-[48px] rounded-lg border-2 border-white/30 px-4 font-semibold disabled:opacity-40" onClick={() => {
              const name = guest.trim();
              run(() => addRoundPlayer(view.id, { guest: name, teeId: newTee }), `${name} added`);
              setGuest('');
            }}>{t("Add")}</button>
          </div>
        </div>
      )}
      <p className="text-xs text-silver-400">{t("A player on other tees gets their handicap from their own tee, adjusted for the difference in par, so net scores compare fairly.")}</p>
      {msg && !msg.on && said}
    </section>
  );
}
