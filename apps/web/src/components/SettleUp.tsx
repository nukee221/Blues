'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { money } from '@/lib/games/settle';
import { cashAppLink, payNote, settle, venmoLink } from '@/lib/settleUp';
import { useT } from '@/components/LangProvider';

type Report = (kind: string, label: string, balances: Record<string, number> | null) => void;
type Money = Record<string, { label: string; balances: Record<string, number> }>;
const Ctx = createContext<{ report: Report; games: Money } | null>(null);

/** Wraps the games on an everyday card: each game reports its money here, and Settle up adds it all together. */
export function MoneyProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [games, setGames] = useState<Money>({});
  const report = useCallback<Report>((kind, label, balances) => {
    setGames((g) => {
      const has = balances && Object.values(balances).some((c) => c !== 0);
      if (!has) { if (!(kind in g)) return g; const { [kind]: _gone, ...rest } = g; return rest; }
      const prev = g[kind];
      if (prev && prev.label === label && JSON.stringify(prev.balances) === JSON.stringify(balances)) return g;
      return { ...g, [kind]: { label, balances: balances! } };
    });
  }, []);
  const value = useMemo(() => ({ report, games }), [report, games]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A game's money (cents per round player, + wins): reported to Settle up; nothing outside a MoneyProvider. */
export function useGameMoney(kind: string, label: string, balances: Record<string, number> | null) {
  const report = useContext(Ctx)?.report;
  const key = JSON.stringify(balances ?? {});
  useEffect(() => {
    report?.(kind, label, balances);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for balances
  }, [report, kind, label, key]);
  useEffect(() => () => report?.(kind, label, null), [report, kind, label]);
}

export type PayPlayer = { id: string; name: string; playerId: string | null; venmo?: string | null; cashapp?: string | null };

/**
 * Settle up (Stephen, 2026-12-10): every money game added together into the fewest payments. Whoever owes gets Venmo
 * and Cash App buttons with the person, amount and note filled in (when that person has added theirs on Me).
 */
export function SettleUp({ players, me, course, finished }: { players: PayPlayer[]; me: string; course: string; finished: boolean }) {
  const t = useT();
  const games = useContext(Ctx)?.games ?? {};
  const list = Object.values(games);
  const pays = settle(Object.fromEntries(Object.entries(games).map(([k, g]) => [k, g.balances])));
  if (!list.length) return null;
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string) => byId.get(id)?.name ?? 'Player';
  const note = payNote(course, list.map((g) => g.label));
  const link = 'press inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg px-3 text-sm font-bold';
  return (
    <section aria-labelledby="settle-up" className="row-card space-y-3 border-2 border-gold-400/60 p-4" data-testid="settle-up">
      <div>
        <h2 id="settle-up" className="display text-2xl text-gold-400">{t("Settle up")}</h2>
        <p className="text-sm text-silver-300">{list.length === 1 ? `${list[0]!.label}` : t('{games} added together', { games: list.map((g) => g.label).join(' + ') })}, {t('in the fewest payments.')}{finished ? '' : ` ${t('So far: this changes as scores go in.')}`}</p>
      </div>
      {pays.length === 0 ? <p className="font-semibold">{t("All square: nobody owes anything.")}</p> : (
        <ul className="space-y-3">
          {pays.map((x) => {
            const to = byId.get(x.to);
            const mine = byId.get(x.from)?.playerId === me;
            return (
              <li key={`${x.from}-${x.to}`} className="space-y-2 rounded-lg border border-white/15 p-3" data-testid="settle-pay">
                <p className="text-lg font-bold"><span>{mine ? t("You pay") : `${name(x.from)} pays`}</span> {to?.playerId === me ? 'you' : name(x.to)} <span className="text-gold-400">{money(x.cents)}</span></p>
                {mine && (to?.venmo || to?.cashapp ? (
                  <div className="flex gap-2">
                    {to.venmo && <a href={venmoLink(to.venmo, x.cents, note)} target="_blank" rel="noopener noreferrer" className={`${link} bg-[#008CFF] text-white`}>{t("Pay with Venmo")}</a>}
                    {to.cashapp && <a href={cashAppLink(to.cashapp, x.cents)} target="_blank" rel="noopener noreferrer" className={`${link} bg-[#00D632] text-navy-950`}>{t("Pay with Cash App")}</a>}
                  </div>
                ) : (
                  <p className="text-sm text-silver-300">{to?.playerId ? t('{name} hasn’t added a Venmo or Cash App name yet (Me › Venmo / Cash App).', { name: name(x.to) }) : t('{name} is a guest: pay them directly.', { name: name(x.to) })}</p>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-silver-300">{t("The buttons open Venmo or Cash App with the amount filled in; check it there before you send. The app never handles the money.")}</p>
    </section>
  );
}
