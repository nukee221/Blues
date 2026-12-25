import { getT } from '@/lib/i18nServer';
import { MG_FORMAT_LABEL, type MgView } from '@/lib/memberGuest';

const pts = (n: number) => (Number.isInteger(n) ? String(n) : `${Math.floor(n) || ''}½`);
const SEG = ['Front', 'Back'];

/** Event page: the shoot-out winner, each flight's table, then every match by round. */
export default async function MemberGuestBoard({ view }: { view: MgView }) {
  const tr = await getT();
  const team = new Map(view.teams.map((t) => [t.id, t]));
  const nm = (id: string) => team.get(id)?.name ?? 'Team';
  const winner = view.winnerTeamId ? team.get(view.winnerTeamId) : null;
  const rounds = [...new Set(view.matches.map((m) => m.round))];
  const segLabel = (s: number) => (view.holes === 9 ? SEG[s] ?? `Match ${s + 1}` : view.holes === 6 ? `Holes ${s * 6 + 1}–${s * 6 + 6}` : '18 holes');
  return (
    <section aria-labelledby="mg">
      <h2 id="mg" className="eyebrow flex items-baseline justify-between border-b-2 border-gold-400/70 pb-2 text-silver-300">
        <span>🤝 Member/guest</span>
        <span className="text-xs">{view.holes}-hole {MG_FORMAT_LABEL[view.format]}</span>
      </h2>
      {winner && (
        <div className="mt-3 rounded-xl border-2 border-gold-400/70 bg-navy-800 p-3 text-center">
          <p className="eyebrow text-xs text-gold-400">{tr("Shoot-out winner")}</p>
          <p className="display text-2xl">{winner.name}</p>
          <p className="text-sm text-silver-300">{winner.members.join(' & ')}</p>
        </div>
      )}
      {view.tables.map((t) => (
        <div key={t.flight} className="mt-3">
          <p className="eyebrow text-xs text-gold-400">{t.flight === 'Open' ? 'Standings' : `Flight ${t.flight}`}</p>
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-left text-silver-400">
                <th className="py-1 font-semibold">{tr("Team")}</th>
                <th className="w-12 text-center font-semibold">W-H-L</th>
                <th className="w-10 text-right font-semibold">+/−</th>
                <th className="w-10 text-right font-semibold">{tr("Pts")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {t.rows.map((r) => (
                <tr key={r.teamId}>
                  <td className="py-2">
                    <span className="font-semibold">{nm(r.teamId)}</span>
                    <span className="block text-xs text-silver-300">{team.get(r.teamId)?.members.join(' & ')}</span>
                  </td>
                  <td className="text-center">{r.won}-{r.halved}-{r.lost}</td>
                  <td className="text-right">{r.margin > 0 ? `+${r.margin}` : r.margin}</td>
                  <td className="text-gold-grad display text-right text-lg tracking-normal">{pts(r.points)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {rounds.map((rn) => (
        <details key={rn} className="mt-3 rounded-lg bg-navy-800 px-3" open={rounds.length === 1}>
          <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">Round {rn} matches</summary>
          <ul className="divide-y divide-white/10 pb-2">
            {view.matches.filter((m) => m.round === rn).map((m) => {
              const lead = m.up > 0 ? nm(m.a) : m.up < 0 ? nm(m.b) : null;
              const state = m.result === null
                ? (m.started ? `${lead ? `${lead} ${Math.abs(m.up)} up` : tr("All square")} · ${m.left} to play` : m.left === 0 ? tr("Not played") : tr("Not started"))
                : m.result === 0 ? 'Halved' : `${lead} won ${Math.abs(m.up)} up`;
              return (
                <li key={m.id} className="py-2 text-sm">
                  <span className="block text-xs text-silver-400">{segLabel(m.segment)}{team.get(m.a)?.flight ? ` · Flight ${team.get(m.a)?.flight}` : ''}</span>
                  <span className="font-semibold">{nm(m.a)} vs {nm(m.b)}</span>
                  <span className={`block ${m.result === null ? 'text-silver-300' : 'text-gold-400'}`}>{state}</span>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </section>
  );
}
