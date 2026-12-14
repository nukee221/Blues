import { fakePusherSent } from '@/lib/push';

/** e2e only: what the fake notification sender has "sent". Not found unless the server runs with PUSHER=fake. */
export function GET() {
  if (process.env.PUSHER !== 'fake') return new Response('Not found', { status: 404 });
  return Response.json(fakePusherSent());
}
