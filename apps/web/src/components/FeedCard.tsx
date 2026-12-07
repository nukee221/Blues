'use client';
import Link from 'next/link';
import { TrophyIcon } from '@/components/TrophyIcon';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Avatar } from '@/components/Avatar';
import { addComment, deleteComment, toggleLike } from '@/actions/feed';
import type { FeedItem } from '@/lib/feedServer';

const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** One round in the feed: who, where, score and highlights, weather; likes and comments. */
export default function FeedCard({ item, viewerId, canModerate }: { item: FeedItem; viewerId: string; canModerate: boolean }) {
  const router = useRouter();
  const [liked, setLiked] = useState(item.iLiked);
  const [likes, setLikes] = useState(item.likes);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const h = item.h;
  const counts = [h.eagles && plural(h.eagles, 'eagle'), h.birdies && plural(h.birdies, 'birdie'), plural(h.pars, 'par'), h.bogeys && plural(h.bogeys, 'bogey', 'bogeys'), h.doubles && `${h.doubles} double+`].filter(Boolean).join(' · ');
  return (
    <article className="card-dark space-y-3 p-4" data-testid="feed-item" aria-label={`${item.name}, ${item.label}`}>
      <header className="flex items-center gap-3">
        <Avatar playerId={item.playerId} name={item.name} photoVersion={item.photoVersion} size={40} />
        <div className="min-w-0 flex-1">
          <Link href={`/players/${item.playerId}`} className="block truncate font-semibold text-white">{item.name}</Link>
          <span className="block truncate text-sm text-silver-300">{item.label}</span>
          <span className="block text-xs text-silver-400">{day(item.date)}{item.kind === 'tour' ? ' · tour round' : ''}</span>
        </div>
        <div className="shrink-0 text-right">
          <span className="display block text-3xl leading-none">{h.gross}</span>
          <span className="block text-sm font-semibold text-gold-400">{toPar(h.toPar)}{item.holeCount === 9 ? ' · 9 holes' : ''}</span>
        </div>
      </header>
      {h.best && <p className="font-semibold text-gold-400" data-testid="feed-best">{h.best}</p>}
      {item.trophies.map((t) => (
        <p key={t.title + t.detail} className="flex items-center gap-2 rounded-lg border border-gold-400/60 bg-gold-400/10 px-2 py-1 text-sm font-semibold text-gold-400" data-testid="feed-trophy">
          <TrophyIcon className="h-4 w-4 shrink-0" />{t.title}: {t.detail}
        </p>
      ))}
      <p className="text-sm text-silver-300">{counts}</p>
      {item.weather && <p className="text-sm text-silver-300">Played in {item.weather}</p>}
      {item.reactions.length > 0 && (
        <p className="text-sm text-silver-300" data-testid="feed-reactions">
          From the other groups: {item.reactions.map((x, i) => <span key={i} className="mr-2 inline-block"><span className="text-white">{x.text}</span> <span className="text-xs">{x.from}</span></span>)}
        </p>
      )}
      <div className="flex items-center gap-3 border-t border-white/10 pt-2">
        <button
          type="button"
          aria-pressed={liked}
          aria-label={liked ? 'Unlike' : 'Like'}
          disabled={pending}
          onClick={() => start(async () => {
            const r = await toggleLike(item.key);
            if (r.ok) { setLiked(r.data.liked); setLikes(likes + (r.data.liked ? 1 : -1)); }
          })}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 font-semibold ${liked ? 'text-brandred-500' : 'text-silver-300'}`}
        >
          <span aria-hidden>{liked ? '♥' : '♡'}</span> {likes > 0 ? likes : ''}<span className="sr-only"> likes</span>
        </button>
        <span className="text-sm text-silver-300">{item.comments.length ? plural(item.comments.length, 'comment') : ''}</span>
      </div>
      {item.comments.length > 0 && (
        <ul className="space-y-2" aria-label="Comments">
          {item.comments.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-sm">
              <p className="min-w-0 flex-1"><Link href={`/players/${c.playerId}`} className="font-semibold text-white">{c.name}</Link> <span className="text-silver-200">{c.body}</span></p>
              {(c.mine || item.playerId === viewerId || canModerate) && (
                <button type="button" aria-label={`Delete comment by ${c.name}`} className="min-h-[32px] px-1 text-silver-400"
                  onClick={() => start(async () => { const r = await deleteComment(c.id); if (r.ok) router.refresh(); })}>✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addComment(item.key, text);
            if (!r.ok) return setErr(r.error);
            setErr('');
            setText('');
            router.refresh();
          });
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Add a comment" aria-label={`Comment on ${item.name}’s round`}
          className="min-h-[44px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
        <button type="submit" disabled={pending || !text.trim()} className="min-h-[44px] rounded-lg border-2 border-white/25 px-3 font-semibold disabled:opacity-40">Post</button>
      </form>
      {err && <p role="alert" className="text-sm font-semibold text-brandred-500">{err}</p>}
    </article>
  );
}
