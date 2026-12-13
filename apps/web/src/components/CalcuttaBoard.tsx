import { halfBack } from '@hgt/scoring';
import { dollars } from '@/lib/skins';
import type { CalcuttaView, LotRow } from '@/lib/calcutta';
import { getT } from '@/lib/i18nServer';

const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** Event page: the Calcutta — pot, cuts, who bought whom, and the payouts once every card is signed. */
export default async function CalcuttaBoard({ view, final }: { view: CalcuttaView; final: boolean }) {
  const t = await getT();
  const { names, result } = view;
  const nm = (id: string) => names[id] ?? 'Player';
  const owner = (l: LotRow) => (l.buyerPlayerId ? nm(l.buyerPlayerId) : l.buyerName ?? 'Buyer');
  const lotOf = new Map(view.lots.map((l) => [l.playerId, l]));
  return (
    <section aria-labelledby="calcutta">
      <h2 id="calcutta" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>🏆 Calcutta</span>
        <span className="text-xs">pot {dollars(result.pot)}</span>
      </h2>
      <p className="mt-2 text-sm text-silver-300">
        {result.cuts.map((c) => `${c.name} ${c.pct}% ${dollars(c.amount)}`).join(' · ')}
        {result.cuts.length > 0 && ` · purse ${dollars(result.purse)}`}
        {result.cuts.length > 0 && <br />}
        Pays {view.places.map((p, i) => `${ord(i + 1)} ${p}%`).join(' · ')}
      </p>
      {view.placed && result.payouts.length > 0 && (
        <div className="mt-3 space-y-1">
          <p className="eyebrow text-xs text-gold-400">{final ? 'Payouts' : t("Payouts · every card signed")}</p>
          <ul className="divide-y divide-white/10">
            {result.payouts.map((p) => {
              const l = lotOf.get(p.playerId);
              const split = l?.halfBack ? halfBack(l.priceCents, p.amount) : null;
              return (
                <li key={p.playerId} className="flex min-h-[56px] items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="font-semibold">{p.tied ? 'T' : ''}{ord(p.position)} {nm(p.playerId)}</span>
                    <span className="block text-sm text-silver-300">
                      {!l ? t("Not sold: the commissioner decides") : split ? `${owner(l)} ${dollars(split.buyerGets)} · ${nm(p.playerId)} ${dollars(split.playerGets)}` : `to ${owner(l)}`}
                    </span>
                  </span>
                  <span className="text-gold-grad display shrink-0 text-xl tracking-normal">{dollars(p.amount)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!view.placed && view.lots.length > 0 && <p className="mt-2 text-sm text-silver-300">{t("Payouts show once every card is signed.")}</p>}
      <details className="mt-3 rounded-lg bg-navy-800 px-3">
        <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">Who bought whom ({view.lots.length})</summary>
        <ul className="divide-y divide-white/10 pb-2">
          {[...view.lots].sort((a, b) => b.priceCents - a.priceCents).map((l) => (
            <li key={l.playerId} className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-sm">
              <span className="min-w-0"><span className="font-semibold">{nm(l.playerId)}</span> <span className="text-silver-300">· {owner(l)}{l.halfBack ? ' · ½ back' : ''}</span></span>
              <span className="shrink-0 font-semibold">{dollars(l.priceCents)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
