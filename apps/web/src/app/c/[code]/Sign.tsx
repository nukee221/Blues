'use client';
import { useState } from 'react';
import type { GroupView } from '@/actions/scorecard';
import { signCard } from '@/actions/signing';
import { SG, type SignRole } from '@/lib/signingCodes';
import { formatCentral } from '@/lib/time';
import SignaturePad, { SignatureInk } from '@/components/SignaturePad';
import { validInk } from '@/lib/signatureInk';
import { useT } from '@/components/LangProvider';

const ROLE_LABEL: Record<SignRole, string> = { scorer: 'Scorer', attest: 'Attest' };

/** "Card signed" with both names, shown on a locked card. */
export function SignedBanner({ view }: { view: GroupView }) {
  const t = useT();
  const sigs = view.signatures ?? [];
  const who = (role: SignRole) => sigs.find((s) => s.role === role);
  const last = sigs.map((s) => s.signedAt).sort().at(-1);
  return (
    <section aria-label={t("Card signed")} className="card-dark space-y-1 border-2 border-gold-400 p-3">
      <h2 className="display text-2xl text-gold-grad">{sigs.length < 2 ? t("Locked by commissioner") : t("Card signed")}</h2>
      {(['scorer', 'attest'] as const).map((role) => {
        const s = who(role);
        if (!s && sigs.length < 2) return null;
        return (
          <div key={role} className="space-y-1">
            <p className="text-lg font-semibold">{role === 'scorer' ? 'Scorer' : 'Attested'}: {s?.name ?? 'commissioner'}</p>
            {s?.ink && <SignatureInk ink={s.ink} name={s.name} />}
          </div>
        );
      })}
      {last && <p className="text-sm font-semibold text-silver-300">{formatCentral(last)}</p>}
      <p className="text-base">{t("Scores can no longer change. The commissioner can reopen the card.")}</p>
    </section>
  );
}

/**
 * Two-person signing on a complete card: pick your name, enter your 4-digit PIN.
 * Works on any phone holding the code. `pending` (unsent scores on this phone)
 * blocks signing until they are saved.
 */
export default function Sign({
  code,
  view,
  pending,
  blocked = false,
  onSigned,
}: {
  code: string;
  view: GroupView;
  pending: number;
  /** HQ #26: this phone's queue is not ready, or scores it saved earlier can't be read yet: signing waits. */
  blocked?: boolean;
  onSigned: () => void | Promise<void>;
}) {
  const t = useT();
  const [who, setWho] = useState<{ id: string; role: SignRole } | null>(null);
  const [pin, setPin] = useState('');
  const [ink, setInk] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sigs = view.signatures ?? [];
  const signedBy = (role: SignRole) => sigs.find((s) => s.role === role);
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? 'Player';
  const hasSigned = (id: string) => sigs.some((s) => s.playerId === id);

  const choices: { id: string; role: SignRole }[] = [];
  if (view.scorerPlayerId && !signedBy('scorer') && !hasSigned(view.scorerPlayerId)) {
    choices.push({ id: view.scorerPlayerId, role: 'scorer' });
  }
  if (!signedBy('attest')) {
    const others = view.players.filter((p) => p.id !== view.scorerPlayerId && !p.withdrawn && !hasSigned(p.id));
    // Match play: the opponent attests (team match: any player on the other side).
    const otherSide = view.sides && view.sides.length === 2 ? view.sides.find((sd) => !sd.playerIds.includes(view.scorerPlayerId ?? ''))?.playerIds ?? [] : null;
    const eligible = view.kind === 'match' ? (otherSide ? others.filter((p) => otherSide.includes(p.id)) : view.players.length === 2 ? others : []) : others;
    for (const p of eligible) choices.push({ id: p.id, role: 'attest' });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!who || !/^\d{4}$/.test(pin) || !validInk(ink)) return;
    if (pending > 0 || blocked) return setError(t('Scores on this phone are not sent yet. Wait for them to send, then try again.'));
    setBusy(true);
    setError(null);
    try {
      const r = await signCard(code, who.id, pin, who.role, ink);
      if (r.ok) {
        setWho(null);
        setPin('');
        setInk('');
        await onSigned();
        return;
      }
      setPin('');
      if (r.code === SG.wrongPin) setError(t("Wrong PIN. Try again."));
      else if (r.code === SG.pinLocked) setError(t("Too many wrong PINs. Try again later, or ask the commissioner to sign for you."));
      else if (r.code === SG.noPin) {
        setError(t('{name} has no PIN yet. Set your PIN in the app (Me → PIN), or ask the commissioner to sign for you.', { name: nameOf(who.id) }));
      } else {
        setError(t(r.error));
        setWho(null);
        await onSigned(); // locked, already signed, scores changed: re-read the card
      }
    } catch {
      setError(t("No signal. Try again when you have a connection."));
    } finally {
      setBusy(false);
    }
  }

  const big = 'min-h-[56px] w-full rounded text-lg font-bold';
  return (
    <section aria-label={t("Sign card")} className="card-dark space-y-3 border-2 border-gold-400 p-3">
      <h2 className="display text-2xl">{t("Sign card")}</h2>
      <ul className="space-y-1 text-lg font-semibold">
        {(['scorer', 'attest'] as const).map((role) => {
          const s = signedBy(role);
          return (
            <li key={role}>
              {ROLE_LABEL[role]}: {s ? `${s.name} ✓ signed` : t("not signed yet")}
            </li>
          );
        })}
      </ul>

      {blocked ? (
        <p className="text-base font-semibold" data-testid="sign-blocked">⚠ {t('Scores on this phone are not sent yet. Wait for them to send, then try again.')}</p>
      ) : pending > 0 ? (
        <p className="text-base font-semibold">Waiting to send {pending} score{pending === 1 ? '' : 's'} from this phone before signing.</p>
      ) : !who ? (
        choices.length > 0 && (
          <div className="space-y-2">
            <p className="text-lg font-semibold">{t("Who is signing?")}</p>
            {choices.map((c) => (
              <button
                key={`${c.role}-${c.id}`}
                type="button"
                onClick={() => {
                  setWho(c);
                  setPin('');
                  setInk('');
                  setError(null);
                }}
                className={`${big} rounded-lg border-2 border-white/40 bg-transparent text-white`}
              >
                {nameOf(c.id)} ({c.role === 'scorer' ? 'scorer' : 'attest'})
              </button>
            ))}
          </div>
        )
      ) : (
        <form onSubmit={submit} className="space-y-2">
          <label className="block text-lg font-semibold">
            PIN for {nameOf(who.id)}
            <input
              type="password"
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              aria-label={t('PIN for {name}', { name: nameOf(who.id) })}
              className="mt-1 block min-h-[56px] w-full rounded-lg border-2 border-white/30 bg-navy-900 text-white focus:border-gold-400 focus:outline-none px-3 text-center text-3xl tracking-[0.5em]"
            />
          </label>
          <SignaturePad key={who.id + who.role} label={t('Signature of {name}', { name: nameOf(who.id) })} onChange={setInk} />
          {pin.length === 4 && !validInk(ink) && <p className="text-base text-silver-300">{t("Now sign in the white box.")}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setWho(null)} className={`${big} rounded-lg border-2 border-white/40 bg-transparent text-white`}>
              {t("Back")}
            </button>
            <button type="submit" disabled={busy || pin.length !== 4 || !validInk(ink)} className={`${big} bg-gold-400 text-navy-950 disabled:opacity-50`}>
              {t("Sign")}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-lg font-semibold text-brandred-500">
          {error}
        </p>
      )}
    </section>
  );
}
