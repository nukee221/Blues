'use client';
import Link from 'next/link';
import { TrophyIcon } from '@/components/TrophyIcon';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Avatar } from '@/components/Avatar';
import { addComment, deleteComment, toggleLike } from '@/actions/feed';
import type { FeedItem } from '@/lib/feedServer';
import { useT } from '@/components/LangProvider';

const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** One round in the feed: who, where, score and highlights, weather; likes and comments. */
export default function FeedCard({ item, viewerId, canModerate }: { item: FeedItem; viewerId: string; canModerate: boolean }) {
  const t = useT();
  const router = useRouter();
  const [liked, setLiked] = useState(item.iLiked);
  const [likes, setLikes] = useState(item.likes);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState<string[]>([]);
  const [gone, setGone] = useState<Set<string>>(new Set());
  // Once the page's fresh copy has my comment, stop showing the "sending…" one.
  useEffect(() => { setSending((s) => s.filter((b) => !item.comments.some((c) => c.mine && c.body === b))); }, [item.comments]);
  const comments = item.comments.filter((c) => !gone.has(c.id));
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
          <span className="block text-xs text-silver-400">{day(item.date)}{item.kind === 'tour' ? t(" · tour round") : ''}</span>
        </div>
        <div className="shrink-0 text-right">
          <span className="display block text-3xl leading-none">{h.gross}</span>
          <span className="block text-sm font-semibold text-gold-400">{toPar(h.toPar)}{item.holeCount === 9 ? ' · 9 holes' : ''}</span>
        </div>
      </header>
      {h.best && <p className="font-semibold text-gold-400" data-testid="feed-best">{h.best}</p>}
      {item.trophies.map((tro) => (
        <p key={tro.title + tro.detail} className="flex items-center gap-2 rounded-lg border border-gold-400/60 bg-gold-400/10 px-2 py-1 text-sm font-semibold text-gold-400" data-testid="feed-trophy">
          <TrophyIcon className="h-4 w-4 shrink-0" />{tro.title}: {tro.detail}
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
          onClick={() => {
            // The heart changes at once (Stephen, Dec 2026); the server's answer settles it, a failure puts it back.
            const was = liked;
            setLiked(!was); setLikes((n) => n + (was ? -1 : 1));
            start(async () => {
              const r = await toggleLike(item.key).catch(() => null);
              if (!r?.ok) { setLiked(was); setLikes((n) => n + (was ? 1 : -1)); setErr(r && !r.ok ? r.error : t("Not saved: check your connection")); return; }
              if (r.data.liked === was) { setLiked(was); setLikes((n) => n + (was ? 1 : -1)); } // someone else's tap got there first
            });
          }}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 font-semibold ${liked ? 'text-brandred-500' : 'text-silver-300'}`}
        >
          <span aria-hidden>{liked ? '♥' : '♡'}</span> {likes > 0 ? likes : ''}<span className="sr-only"> {t("likes")}</span>
        </button>
        <span className="text-sm text-silver-300">{item.comments.length ? plural(item.comments.length, 'comment') : ''}</span>
      </div>
      {comments.length + sending.length > 0 && (
        <ul className="space-y-2" aria-label={t("Comments")}>
          {comments.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-sm">
              <p className="min-w-0 flex-1"><Link href={`/players/${c.playerId}`} className="font-semibold text-white">{c.name}</Link> <span className="text-silver-200">{c.body}</span></p>
              {(c.mine || item.playerId === viewerId || canModerate) && (
                <button type="button" aria-label={`Delete comment by ${c.name}`} className="min-h-[32px] px-1 text-silver-400"
                  onClick={() => {
                    setGone((g) => new Set(g).add(c.id)); // gone at once; back if it couldn't be deleted
                    start(async () => {
                      const r = await deleteComment(c.id).catch(() => null);
                      if (r?.ok) return router.refresh();
                      setGone((g) => { const n = new Set(g); n.delete(c.id); return n; });
                      setErr(r && !r.ok ? r.error : t("Not deleted: check your connection"));
                    });
                  }}>✕</button>
              )}
            </li>
          ))}
          {sending.map((body, i) => (
            <li key={`sending-${i}`} className="flex items-start gap-2 text-sm" data-testid="comment-sending">
              <p className="min-w-0 flex-1"><span className="font-semibold text-white">{t("You")}</span> <span className="text-silver-200">{body}</span> <span className="text-silver-400">· sending…</span></p>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          // The comment shows at once as "sending…"; the box gets the words back if it fails.
          const body = text.trim();
          if (!body) return;
          setSending((s) => [...s, body]);
          setText('');
          setErr('');
          start(async () => {
            const r = await addComment(item.key, body).catch(() => null);
            if (!r?.ok) { setSending((s) => s.filter((x) => x !== body)); setText(body); return setErr(r && !r.ok ? r.error : t("Not posted: check your connection")); }
            router.refresh();
          });
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder={t("Add a comment")} aria-label={t('Comment on {name}’s round', { name: item.name })}
          className="min-h-[44px] min-w-0 flex-1 rounded-lg border-2 border-white/20 bg-navy-800/80 px-3 text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
        <button type="submit" disabled={pending || !text.trim()} className="min-h-[44px] rounded-lg border-2 border-white/25 px-3 font-semibold disabled:opacity-40">{t("Post")}</button>
      </form>
      {err && <p role="alert" className="text-sm font-semibold text-brandred-500">{err}</p>}
    </article>
  );
}
