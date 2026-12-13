'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Avatar } from '@/components/Avatar';
import { deleteMessage, getChat, markChatRead, postMessage, toggleReaction, type ChatMessage, type ChatView } from '@/actions/chat';
import { EMOJIS } from '@/lib/chat';
import { useT } from '@/components/LangProvider';
import { everyOnScreen } from '@/lib/poll';

const POLL_MS = 10_000;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Messages oldest first (newest at the bottom), reactions, delete, and the box to write in. */
export default function ChatRoom({ initial }: { initial: ChatView }) {
  const t = useT();
  const [v, setV] = useState(initial);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const bottom = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | undefined>(initial.messages.at(-1)?.id);

  async function refresh() {
    const r = await getChat();
    if (!r.ok) return;
    setV(r.data);
    const newest = r.data.messages.at(-1)?.id;
    if (newest && newest !== lastId.current) {
      lastId.current = newest;
      await markChatRead();
      bottom.current?.scrollIntoView({ block: 'end' });
    }
  }
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
    void fetch('/api/chat/read', { method: 'POST' }).catch(() => {});
    const stop = everyOnScreen(() => void refresh(), POLL_MS);
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? t("Something went wrong"));
        else after?.();
        await refresh();
      } catch {
        setError(t("Could not reach the server. Try again."));
      }
    });
  }

  async function loadEarlier() {
    const first = (older[0] ?? v.messages[0])?.createdAt;
    if (!first) return;
    const r = await getChat(first);
    if (r.ok) {
      setOlder([...r.data.messages, ...older]);
      setHasMore(r.data.hasMore);
    }
  }

  const all = [...older, ...v.messages.filter((m) => !older.some((o) => o.id === m.id))];
  return (
    <div className="space-y-3">
      {hasMore && (
        <button type="button" onClick={() => void loadEarlier()} className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border-2 border-white/20 font-label font-semibold uppercase tracking-wider text-silver-300">
          {t("Show earlier messages")}
        </button>
      )}
      {all.length === 0 && <p className="card-dark p-4 text-silver-300">{t("No messages yet. Say hello!")}</p>}
      <ol className="space-y-2" aria-label={t("Messages")}>
        {all.map((m) => (
          <li key={m.id} aria-label={m.follow ? 'Following' : m.auto ? t("Tour news") : `${m.authorName}`} className={m.follow ? 'rounded-lg border-l-4 border-sky-400 bg-navy-800 px-3 py-2' : m.auto ? 'rounded-lg border-l-4 border-gold-400 bg-navy-800 px-3 py-2' : 'row-card px-3 py-2'}>
            <div className="flex items-start gap-2">
              {m.auto ? (
                <span aria-hidden="true" className="mt-0.5 text-lg">{m.follow ? '★' : '⛳'}</span>
              ) : (
                <Avatar playerId={m.authorId!} name={m.authorName ?? 'Player'} photoVersion={m.photoVersion} size={32} />
              )}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className={`font-semibold ${m.follow ? 'text-sky-300' : m.auto ? 'text-gold-400' : 'text-white'}`}>{m.follow ? t("Following · only you see this") : m.auto ? t("Tour news") : m.authorName}</span>
                  <span className="text-xs text-silver-400">{when(m.createdAt)}</span>
                </p>
                <p className="whitespace-pre-wrap break-words text-white">{m.follow ? m.body.replace(/^★ /, '') : m.body}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {EMOJIS.map((e) => {
                    const r = m.reactions.find((x) => x.emoji === e);
                    return (
                      <button key={e} type="button" disabled={pending} aria-label={`${r?.mine ? 'Remove' : 'React'} ${e}`} aria-pressed={!!r?.mine}
                        onClick={() => act(() => toggleReaction(m.id, e))}
                        className={`inline-flex h-9 min-w-[44px] items-center justify-center gap-1 rounded-full px-2 text-sm ${r?.mine ? 'bg-gold-400 text-navy-950' : r ? 'bg-navy-700 text-white' : 'text-silver-400 opacity-60'}`}>
                        {e}
                        {r && <span className="font-semibold tabular-nums">{r.count}</span>}
                      </button>
                    );
                  })}
                  {m.canDelete && (
                    <button type="button" disabled={pending} onClick={() => { if (window.confirm(t("Delete this message?"))) act(() => deleteMessage(m.id)); }}
                      className="ml-auto inline-flex min-h-[36px] items-center px-2 text-xs text-silver-400 underline">
                      {t("Delete")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div ref={bottom} />
      <form
        className="card-dark space-y-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => postMessage(text), () => setText(''));
        }}
      >
        <label className="sr-only" htmlFor="chat-text">{t("Message")}</label>
        <textarea id="chat-text" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Say something to the tour…")}
          className="block w-full rounded-lg border-2 border-white/20 bg-navy-900 px-3 py-2 text-base text-white placeholder:text-silver-400 focus:border-gold-400 focus:outline-none" />
        <button type="submit" disabled={pending || !text.trim()} className="btn-gold w-full disabled:opacity-50">
          {t("Send")}
        </button>
        {error && <p role="alert" className="font-semibold text-brandred-500">{error}</p>}
      </form>
    </div>
  );
}
