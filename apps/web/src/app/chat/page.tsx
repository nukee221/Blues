import { requireTourPlayer } from '@/lib/auth';
import { getChat } from '@/actions/chat';
import ChatRoom from './ChatRoom';

export const dynamic = 'force-dynamic';

/** The tour's chat: players' posts and the app's own news. */
export default async function ChatPage() {
  await requireTourPlayer();
  const result = await getChat();
  // Marked read by ChatRoom once it's on screen: the tab loads this page in the background too.
  return (
    <div className="space-y-4">
      <h1 className="display text-5xl">
        Tour <span className="text-gold-grad">chat</span>
      </h1>
      {result.ok ? <ChatRoom initial={result.data} /> : <p className="card-dark p-4 text-silver-300">The chat could not load. Try again.</p>}
    </div>
  );
}
