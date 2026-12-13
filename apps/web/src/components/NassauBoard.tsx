import type { NassauBet } from '@hgt/scoring';
import { dollars } from '@/lib/skins';
import type { NassauResult, NassauType } from '@/lib/nassau';
import { getT } from '@/lib/i18nServer';
import type { T } from '@/lib/i18n';

const SEG = { front: 'Front 9', back: 'Back 9', overall: 'Overall' } as const;
const signed = (c: number) => (c > 0 ? `+${dollars(c)}` : c < 0 ? `−${dollars(-c)}` : 'Even');

function betLabel(b: NassauBet, t: T): string {
  if (b.press === 0) return t(SEG[b.segment]);
  const seg = b.segment === 'overall' ? 'Overall' : b.segment === 'front' ? 'Front' : 'Back';
  if (b.press > 1) return seg === 'Overall' ? t('Overall press {n} (from {from})', { n: b.press, from: b.from }) : seg === 'Front' ? t('Front press {n} (from {from})', { n: b.press, from: b.from }) : t('Back press {n} (from {from})', { n: b.press, from: b.from });
  return seg === 'Overall' ? t('Overall press (from {from})', { from: b.from }) : seg === 'Front' ? t('Front press (from {from})', { from: b.from }) : t('Back press (from {from})', { from: b.from });
}

function betState(b: NassauBet, a: string, bName: string, t: T): string {
  const lead = b.up > 0 ? t('{name} {n} up', { name: a, n: b.up }) : b.up < 0 ? t('{name} {n} up', { name: bName, n: -b.up }) : t('All square');
  if (b.result === null) return t('{lead} · {n} to play', { lead, n: b.left });
  if (b.result === 0) return t('Halved');
  return t('{name} won {n} up', { name: b.result > 0 ? a : bName, n: Math.abs(b.up) });
}

/** Event page: each round's Nassau — money per player, then each match bet by bet (or the pool's winners). */
export default async function NassauBoard({ result, type, cents, players }: { result: NassauResult; type: NassauType; cents: number; players: number }) {
  const t = await getT();
  const { names, rounds } = result;
  const nm = (id: string) => names[id] ?? 'Player';
  const money = cents > 0;
  return (
    <section aria-labelledby="nassau">
      <h2 id="nassau" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>🤝 Nassau</span>
        <span className="text-xs">{players} in · {type === 'match' ? `head-to-head${money ? ` · ${dollars(cents)} a bet` : ''}` : `pool${money ? ` · ${dollars(cents)} buy-in` : ''}`}</span>
      </h2>
      {rounds.map((r) =>
        r.games.map((g) => {
          const title = [rounds.length > 1 ? `Round ${r.round}` : null, r.games.length > 1 ? (g.mode === 'net' ? 'Net' : 'Gross') : null].filter(Boolean).join(' · ');
          const key = `${r.round}-${g.mode}`;
          if (g.pool) {
            return (
              <div key={key} className="mt-3 space-y-2">
                {title && <p className="eyebrow text-xs text-gold-400">{title}</p>}
                {money && <p className="text-sm text-silver-300">Pot {dollars(g.pool.pot)} · {dollars(g.pool.segments[0]?.share ?? 0)} each for front, back and overall{!r.final && ' · so far'}</p>}
                <ul className="divide-y divide-white/10">
                  {g.pool.segments.map((s) => (
                    <li key={s.segment} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                      <span className="font-semibold">{t(SEG[s.segment])}</span>
                      <span className="text-right">
                        {s.waiting ? <span className="text-silver-400">{t("Waiting on scores")}</span> : s.winners.length === 0 ? <span className="text-silver-400">{t("Not played")}</span> : (
                          <>
                            <span className="font-semibold">{s.winners.map(nm).join(', ')}</span> <span className="text-silver-300">· {s.low}</span>
                            {money && <span className="text-gold-grad display ml-2 text-xl tracking-normal">{dollars(s.each)}{s.winners.length > 1 ? ' each' : ''}</span>}
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          }
          const totals = new Map<string, number>();
          for (const m of g.matches) {
            totals.set(m.a, (totals.get(m.a) ?? 0) + (money ? m.amount : m.units));
            totals.set(m.b, (totals.get(m.b) ?? 0) - (money ? m.amount : m.units));
          }
          const show = (v: number) => (money ? signed(v) : v > 0 ? `+${v} bet${v === 1 ? '' : 's'}` : v < 0 ? `−${-v} bet${v === -1 ? '' : 's'}` : 'Even');
          return (
            <div key={key} className="mt-3 space-y-2">
              {title && <p className="eyebrow text-xs text-gold-400">{title}</p>}
              <p className="text-sm text-silver-300">{r.final ? 'Settled' : t("Decided bets so far")} · presses start at 2 down</p>
              <ul className="divide-y divide-white/10">
                {[...totals.entries()].sort((x, y) => y[1] - x[1] || nm(x[0]).localeCompare(nm(y[0]))).map(([id, v]) => (
                  <li key={id} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                    <span className="truncate font-semibold">{nm(id)}</span>
                    <span className={`display shrink-0 text-xl tracking-normal ${v > 0 ? 'text-gold-grad' : v < 0 ? 'text-red-300' : 'text-silver-300'}`}>{show(v)}</span>
                  </li>
                ))}
              </ul>
              {g.matches.map((m) => (
                <details key={`${m.a}-${m.b}`} className="rounded-lg bg-navy-800 px-3">
                  <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 font-semibold">
                    <span className="min-w-0 py-2">{nm(m.a)} vs {nm(m.b)}</span>
                    <span className="shrink-0 text-sm text-silver-300">{m.units === 0 ? 'Even' : `${m.units > 0 ? nm(m.a) : nm(m.b)} ${money ? dollars(Math.abs(m.amount)) : `+${Math.abs(m.units)}`}`}</span>
                  </summary>
                  <ul className="divide-y divide-white/10 pb-2">
                    {m.bets.map((b) => (
                      <li key={`${b.segment}-${b.press}`} className="flex min-h-[40px] items-center justify-between gap-3 py-1 text-sm">
                        <span className={b.press ? 'pl-3 text-silver-300' : 'font-semibold'}>{betLabel(b, t)}</span>
                        <span className={`text-right ${b.result === null ? 'text-silver-300' : ''}`}>{betState(b, nm(m.a), nm(m.b), t)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          );
        }),
      )}
    </section>
  );
}
