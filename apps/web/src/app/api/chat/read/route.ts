import { NextResponse } from 'next/server';
import { markChatRead } from '@/actions/chat';

export const dynamic = 'force-dynamic';

/** Opening the chat marks it read. A plain request rather than a server action, so a tab tapped meanwhile isn't held up. */
export async function POST() {
  const r = await markChatRead();
  return NextResponse.json({ ok: r.ok }, { status: r.ok ? 200 : 400 });
}
