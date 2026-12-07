'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { findPlayers, invitePlayer, requestClub, setFindable, type FoundPlayer } from '@/actions/clubs';

const field = 'min-h-[48px] w-full rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-lg text-white focus:border-gold-400 focus:outline-none';

/** Ask to start a club (a commissioner approves it). */
export function StartClubForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await requestClub(name);
          if (!r.ok) return setMsg(r.error);
          setName('');
          setMsg('Sent. A commissioner will approve it; you’re its first admin.');
          router.refresh();
        });
      }}
    >
      <label htmlFor="club-name" className="eyebrow block text-silver-300">Club name</label>
      <input id="club-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required className={field} />
      <button type="submit" disabled={pending || name.trim().length < 2} className="btn-gold w-full disabled:opacity-50">Ask to start this club</button>
      {msg && <p role="status" className="text-sm text-silver-300">{msg}</p>}
    </form>
  );
}

/** "Clubs can find me": the private-profile switch. */
export function FindableSwitch({ findable }: { findable: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(findable);
  const [pending, start] = useTransition();
  return (
    <label className="flex min-h-[56px] items-center justify-between gap-3">
      <span>
        <span className="block font-semibold">Clubs can find me</span>
        <span className="block text-sm text-silver-300">Off: clubs can’t search for you. You can still ask to join a club.</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.checked;
          setOn(v);
          start(async () => {
            const r = await setFindable(v);
            if (!r.ok) setOn(!v);
            router.refresh();
          });
        }}
        className="h-7 w-12 shrink-0 accent-gold-400"
      />
    </label>
  );
}

/** Club admin: search players by name and invite them. */
export function InvitePlayers({ clubId }: { clubId: string }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FoundPlayer[] | null>(null);
  const [sent, setSent] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await findPlayers(clubId, q);
            if (!r.ok) return setErr(r.error);
            setErr('');
            setFound(r.data);
          });
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Player’s name" placeholder="Player’s name" className={`${field} min-w-0 flex-1`} />
        <button type="submit" disabled={pending} className="min-h-[48px] rounded-lg border-2 border-white/25 px-4 font-semibold disabled:opacity-40">Find</button>
      </form>
      {err && <p role="alert" className="text-sm font-semibold text-brandred-500">{err}</p>}
      {found && found.length === 0 && <p className="text-sm text-silver-300">No one found by that name.</p>}
      {found && found.length > 0 && (
        <ul className="divide-y divide-white/10" aria-label="Players found">
          {found.map((p) => (
            <li key={p.id} className="flex min-h-[56px] items-center gap-3 py-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{p.name}</span>
                {p.homeClub && <span className="block truncate text-sm text-silver-300">{p.homeClub}</span>}
              </span>
              {sent[p.id] ? (
                <span className="text-sm font-semibold text-gold-400">{sent[p.id] === 'active' ? 'Added' : 'Invited'}</span>
              ) : (
                <button
                  type="button"
                  aria-label={`Invite ${p.name}`}
                  disabled={pending}
                  onClick={() => start(async () => {
                    const r = await invitePlayer(clubId, p.id);
                    if (!r.ok) return setErr(r.error);
                    setSent({ ...sent, [p.id]: r.data.status });
                    router.refresh();
                  })}
                  className="min-h-[44px] rounded-lg bg-gold-400 px-3 font-label text-sm font-semibold uppercase tracking-wider text-navy-950"
                >
                  Invite
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
