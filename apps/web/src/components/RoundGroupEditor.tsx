'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addRoundPlayer, removeRoundPlayer, setRoundPlayerTee } from '@/actions/roundPlayers';
import type { CasualRoundView } from '@/lib/casualRoundServer';
import { useT } from '@/components/LangProvider';

const field = 'min-h-[48px] rounded-lg border-2 border-white/25 bg-navy-900 px-2 text-white';

/** Who's in the group and which tee each plays from (0090). Anyone in the round can change it while it's being played. */
export default function RoundGroupEditor({ view, me, scored }: { view: CasualRoundView; me: string; scored: Record<string, number> }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [who, setWho] = useState('');
  const [guest, setGuest] = useState('');
  const [newTee, setNewTee] = useState(view.teeId);
  const { tees, people, perPlayerTees } = view.edit;
  const full = view.players.length >= 5;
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
          const n = scored[p.id] ?? 0;
          return (
            <li key={p.id} className="space-y-2 py-2" aria-label={p.name}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">{p.name}{mine ? ` (${t('you')})` : ''}{p.playerId ? '' : ` (${t('guest')})`}</span>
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
                  }}>{mine ? 'Leave' : 'Remove'}</button>
                )}
              </div>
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
      {msg && <p role={msg.ok ? 'status' : 'alert'} data-testid="group-msg" className={`text-sm font-semibold ${msg.ok ? 'text-gold-400' : 'text-red-300'}`}>{msg.text}</p>}
    </section>
  );
}
