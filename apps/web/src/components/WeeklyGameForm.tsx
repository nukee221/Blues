'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveWeeklyGame } from '@/actions/weeklyGames';
import { Choice, DollarField, numField, toCents } from '@/components/GameParts';
import { WEEKDAYS, type WeeklySettings } from '@/lib/weeklyGame';

type Saved = WeeklySettings & { id: string; name: string; weekday: number; courseId: string };
const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none';

/** Set up or change a club weekly money game. */
export default function WeeklyGameForm({ clubId, courses, game }: { clubId: string; courses: { id: string; name: string }[]; game?: Saved }) {
  const router = useRouter();
  const [name, setName] = useState(game?.name ?? '');
  const [weekday, setWeekday] = useState(String(game?.weekday ?? 6));
  const [courseId, setCourseId] = useState(game?.courseId ?? '');
  const [buyIn, setBuyIn] = useState(game ? String(game.buyInCents / 100) : '10');
  const [payout, setPayout] = useState<WeeklySettings['payout']>(game?.payout ?? 'skins');
  const [share, setShare] = useState(String(game?.skinsShare ?? 50));
  const [places, setPlaces] = useState((game?.places ?? [50, 30, 20]).join('/'));
  const [counts, setCounts] = useState<'net' | 'gross'>(game?.counts ?? 'net');
  const [percent, setPercent] = useState(String(game?.percent ?? 100));
  const [offLow, setOffLow] = useState(game?.offLow ?? false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const int = (v: string) => Math.round(Number(v) || 0);
  const save = () => start(async () => {
    const r = await saveWeeklyGame(clubId, game?.id ?? null, {
      name, weekday: int(weekday), courseId, buyInCents: toCents(buyIn), payout, skinsShare: Math.max(0, Math.min(100, int(share))),
      places: places.split(/[^0-9]+/).filter(Boolean).map(int), counts, percent: Math.max(0, Math.min(100, int(percent))), offLow,
    });
    if (!r.ok) return setMsg(r.error);
    router.push(`/clubs/${clubId}/weekly/${r.data.id}`);
    router.refresh();
  });
  return (
    <form className="card-dark space-y-5 p-4" aria-label="Weekly game" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="space-y-1">
        <label htmlFor="wg-name" className="eyebrow block text-silver-300">Name</label>
        <input id="wg-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Saturday skins" className={field} />
      </div>
      <div className="space-y-1">
        <label htmlFor="wg-day" className="eyebrow block text-silver-300">Every</label>
        <select id="wg-day" value={weekday} onChange={(e) => setWeekday(e.target.value)} className={field}>
          {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="wg-course" className="eyebrow block text-silver-300">Course</label>
        <select id="wg-course" value={courseId} onChange={(e) => setCourseId(e.target.value)} className={field}>
          <option value="">Pick a course</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <DollarField id="wg-buyin" label="Buy-in" help="Each player puts this in every week. The app keeps track; cash changes hands at the club." value={buyIn} onChange={setBuyIn} />
      <Choice legend="Pot pays" value={payout} onChange={setPayout}
        help={payout === 'skins' ? 'Lowest score on a hole across every group wins a skin. The pot is split by skins.' : payout === 'places' ? 'Best totals of finished rounds win.' : 'Part of the pot pays skins, the rest pays places.'}
        options={[{ value: 'skins', label: 'Skins' }, { value: 'places', label: 'Low places' }, { value: 'both', label: 'Both' }]} />
      {payout === 'both' && (
        <div className="space-y-1">
          <label htmlFor="wg-share" className="eyebrow block text-silver-300">Skins share %</label>
          <input id="wg-share" type="number" inputMode="numeric" min={0} max={100} value={share} onChange={(e) => setShare(e.target.value)} className={numField} />
        </div>
      )}
      {payout !== 'skins' && (
        <div className="space-y-1">
          <label htmlFor="wg-places" className="eyebrow block text-silver-300">Places %</label>
          <p className="text-sm text-silver-300">1st/2nd/3rd… adding up to 100. Ties split.</p>
          <input id="wg-places" inputMode="numeric" value={places} onChange={(e) => setPlaces(e.target.value)} className={field} />
        </div>
      )}
      <Choice legend="Scores" value={counts} onChange={setCounts} options={[{ value: 'net', label: 'Net' }, { value: 'gross', label: 'Gross' }]} />
      {counts === 'net' && (
        <>
          <div className="space-y-1">
            <label htmlFor="wg-pct" className="eyebrow block text-silver-300">Handicap %</label>
            <p className="text-sm text-silver-300">Share of each course handicap that counts. 100 is full.</p>
            <input id="wg-pct" type="number" inputMode="numeric" min={0} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} className={numField} />
          </div>
          <Choice legend="Off the low man" help="The lowest handicap in the whole field plays off 0." value={offLow} onChange={setOffLow}
            options={[{ value: false, label: 'No' }, { value: true, label: 'Yes' }]} />
        </>
      )}
      {msg && <p role="alert" className="font-semibold text-brandred-500">{msg}</p>}
      <button type="submit" disabled={pending} className="btn-gold min-h-[56px] w-full">{game ? 'Save' : 'Start the weekly game'}</button>
    </form>
  );
}
