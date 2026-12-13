'use client';
import { useEffect, useState, useTransition } from 'react';
import { saveClosest } from '@/actions/scorecard';
import { formatDistance } from '@/lib/closestPin';
import { useT } from '@/components/LangProvider';

type Props = {
  code: string;
  hole: number;
  players: { id: string; name: string }[];
  mine: { playerId: string; inches: number } | null;
  leader: { name: string; inches: number } | null;
  canEdit: boolean;
  onSaved: () => void;
};

/** On a closest-to-the-pin hole: who in the group is closest and how far, plus the round's leader so far. */
export default function ClosestPinPanel({ code, hole, players, mine, leader, canEdit, onSaved }: Props) {
  const t = useT();
  const [who, setWho] = useState(mine?.playerId ?? '');
  const [ft, setFt] = useState(mine ? String(Math.floor(mine.inches / 12)) : '');
  const [inch, setInch] = useState(mine ? String(mine.inches % 12) : '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    setWho(mine?.playerId ?? '');
    setFt(mine ? String(Math.floor(mine.inches / 12)) : '');
    setInch(mine ? String(mine.inches % 12) : '');
    setError(null);
  }, [hole, mine?.playerId, mine?.inches]);

  const save = (clear: boolean) => {
    setError(null);
    const inches = (Number(ft) || 0) * 12 + (Number(inch) || 0);
    if (!clear && !who) return setError(t("Choose the player"));
    if (!clear && inches < 1) return setError(t("Enter the distance"));
    if (!clear && (Number(inch) || 0) > 11) return setError(t("Inches must be 0–11"));
    start(async () => {
      try {
        const r = await saveClosest(code, hole, clear ? null : who, clear ? null : inches);
        if (!r.ok) setError(t(r.error));
        else onSaved();
      } catch {
        setError(t("Not saved: check your connection and try again"));
      }
    });
  };

  const mineName = mine ? players.find((p) => p.id === mine.playerId)?.name ?? 'Player' : null;
  const field = 'min-h-[48px] rounded-lg border-2 border-white/30 bg-navy-900 px-3 text-lg text-white';
  return (
    <section aria-label={t("Closest to the pin")} className="space-y-2 rounded-xl border-2 border-gold-400/70 bg-navy-800 p-3">
      <h3 className="eyebrow text-gold-400">📍 Closest to the pin</h3>
      <p className="text-base text-silver-300">
        {leader ? <>Closest so far: <span className="font-semibold text-white">{leader.name}</span>, {formatDistance(leader.inches)}</> : t("Nobody on the green yet this round.")}
      </p>
      {!canEdit ? (
        mineName && <p className="text-base">{t("This group:")} <span className="font-semibold">{mineName}</span>, {formatDistance(mine!.inches)}</p>
      ) : (
        <>
          <p className="text-sm text-silver-300">{t("If anyone in the group is on the green, enter whoever is closest.")}</p>
          <label className="block">
            <span className="sr-only">{t("Closest player")}</span>
            <select value={who} onChange={(e) => setWho(e.target.value)} className={`${field} w-full`} aria-label={t("Closest player")}>
              <option value="">{t("Nobody on the green")}</option>
              {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-2">
            <input inputMode="numeric" pattern="[0-9]*" value={ft} onChange={(e) => setFt(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label={t("Feet")} placeholder="0" className={`${field} w-20 text-center`} />
            <span className="text-silver-300">{t("ft")}</span>
            <input inputMode="numeric" pattern="[0-9]*" value={inch} onChange={(e) => setInch(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label={t("Inches")} placeholder="0" className={`${field} w-20 text-center`} />
            <span className="text-silver-300">{t("in")}</span>
            <button type="button" disabled={pending} onClick={() => save(!who)} className="btn-gold ml-auto min-h-[48px] px-4">{who || !mine ? 'Save' : 'Clear'}</button>
          </div>
        </>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-brandred-500">{error}</p>}
    </section>
  );
}
