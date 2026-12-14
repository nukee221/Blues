/**
 * Universal Links (store apps step 7): tapped links to this site open the iPhone app when it is installed. The team id
 * comes from Vercel env APPLE_TEAM_ID (Apple Developer › Membership); without it this is a 404.
 */
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const team = process.env.APPLE_TEAM_ID?.trim();
  if (!team) return new Response('Not found', { status: 404 });
  return Response.json({ applinks: { details: [{ appIDs: [`${team}.com.golfformatclub.app`], components: [{ '/': '/*' }] }] } });
}
