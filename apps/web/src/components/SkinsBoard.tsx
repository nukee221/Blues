import { getT } from '@/lib/i18nServer';
import { dollars, type RoundSkins } from '@/lib/skins';

/** Event page: each round's skins — who won what and the payout, then hole by hole. */
export default async function SkinsBoard({ rounds, carry, players }: { rounds: RoundSkins[]; carry: boolean; players: number }) {
  const t = await getT();
  return (
    <section aria-labelledby="skins">
      <h2 id="skins" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>💰 Skins</span>
        <span className="text-xs">{players} in · {carry ? t("ties carry over") : t("ties win nothing")}</span>
      </h2>
      {rounds.map((r) =>
        r.games.map((g) => {
          const title = [rounds.length > 1 ? `Round ${r.round}` : null, r.games.length > 1 ? (g.mode === 'net' ? 'Net' : 'Gross') : null].filter(Boolean).join(' · ');
          const money = g.pot > 0;
          return (
            <div key={`${r.round}-${g.mode}`} className="mt-3 space-y-2">
              {title && <p className="eyebrow text-xs text-gold-400">{title}</p>}
              <p className="text-sm text-silver-300">
                {g.skinsWon === 0 ? t("No skins won yet") : (g.skinsWon === 1 ? t('1 skin won') : t('{n} skins won', { n: g.skinsWon }))}
                {money && <> · pot {dollars(g.pot)}{g.skinsWon > 0 && <> · {dollars(g.perSkin)} a skin</>}</>}
                {!r.final && ' · so far'}
                {r.final && g.skinsWon === 0 && money && t(" · buy-ins go back")}
              </p>
              {g.players.length > 0 && (
                <ul className="divide-y divide-white/10">
                  {g.players.map((p) => (
                    <li key={p.playerId} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                      <span className="truncate font-semibold">{g.names[p.playerId] ?? 'Player'}</span>
                      <span className="shrink-0 text-right">
                        <span className="text-silver-300">{p.skins} skin{p.skins === 1 ? '' : 's'}</span>
                        {money && <span className="text-gold-grad display ml-2 text-xl tracking-normal">{dollars(p.amount)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <details className="rounded-lg bg-navy-800 px-3">
                <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">{t("Hole by hole")}</summary>
                <ul className="divide-y divide-white/10 pb-2">
                  {g.holes.map((h) => (
                    <li key={h.hole} className="flex min-h-[40px] items-center justify-between gap-3 py-1 text-sm">
                      <span className="font-semibold">Hole {h.hole}</span>
                      <span className="text-right">
                        {h.winnerId ? (
                          <><span className="font-semibold">{g.names[h.winnerId] ?? 'Player'}</span> <span className="text-silver-300">· {h.low}{h.skins > 1 ? ` · ${h.skins} skins` : ''}</span></>
                        ) : h.waiting ? (
                          <span className="text-silver-400">{t("Waiting on scores")}</span>
                        ) : h.low === null ? (
                          <span className="text-silver-400">{t("Not played")}</span>
                        ) : (
                          <span className="text-silver-400">Tied at {h.low}{h.carried ? t(" · carries over") : ''}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {g.leftover > 0 && r.final && <p className="pb-2 text-sm text-silver-300">{g.leftover} skin{g.leftover === 1 ? '' : 's'} still tied after the last hole: shared among the skins won.</p>}
              </details>
            </div>
          );
        }),
      )}
    </section>
  );
}
