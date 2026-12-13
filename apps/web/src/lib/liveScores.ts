/**
 * Calls `onChange` when any score changes (Supabase realtime), for a signed-in leaderboard. The database
 * code (~240 kB before compression) is loaded only here, after the board is on screen, so the leaderboard
 * and Watch pages open without it (speed, Dec 2026). Returns a stop function.
 */
export function watchScores(name: string, onChange: () => void): () => void {
  let stopped = false;
  let stop = () => {};
  void import('@/lib/supabase/browser')
    .then(({ createBrowserClient }) => {
      if (stopped) return;
      const supabase = createBrowserClient();
      const channel = supabase.channel(name).on('postgres_changes', { event: '*', schema: 'public', table: 'scores' }, onChange).subscribe();
      stop = () => void supabase.removeChannel(channel);
    })
    .catch(() => {}); // the poll still keeps the board fresh
  return () => {
    stopped = true;
    stop();
  };
}
