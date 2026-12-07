'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { answerMoment } from '@/actions/trophies';
import { answerGoal } from '@/actions/goals';
import { TrophyIcon } from '@/components/TrophyIcon';

type Ask = { id: string; title: string; detail: string; roundKey: string; goalId?: string };

/** New records, holes-in-one, eagles and goals reached: the app asks before anything goes on the feed (Batch 7 step 5). */
export default function SharePrompt({ asks }: { asks: Ask[] }) {
  const router = useRouter();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const left = asks.filter((a) => !gone.has(`${a.roundKey}|${a.id}`));
  if (!left.length) return null;
  const answer = (a: Ask, share: boolean) => start(async () => {
    const r = a.goalId ? await answerGoal(a.goalId, share) : await answerMoment(a.roundKey, a.id, share);
    if (!r.ok) return setMsg(r.error);
    setGone(new Set([...gone, `${a.roundKey}|${a.id}`]));
    router.refresh();
  });
  return (
    <section aria-label="Share to your feed?" className="space-y-2">
      <h2 className="eyebrow text-gold-400">New for you: share to your feed?</h2>
      {left.map((a) => (
        <div key={`${a.roundKey}|${a.id}`} className="rounded-xl border-2 border-gold-400 bg-gold-400/15 p-3" data-testid="share-ask">
          <p className="flex items-center gap-2 font-semibold text-gold-400"><TrophyIcon className="h-5 w-5" />{a.title}</p>
          <p className="text-white">{a.detail}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" disabled={pending} onClick={() => answer(a, false)} className="min-h-[48px] rounded-lg border-2 border-white/30 font-semibold">Not now</button>
            <button type="button" disabled={pending} onClick={() => answer(a, true)} className="btn-gold min-h-[48px]">Share</button>
          </div>
        </div>
      ))}
      {msg && <p role="alert" className="font-semibold text-red-400">{msg}</p>}
    </section>
  );
}
