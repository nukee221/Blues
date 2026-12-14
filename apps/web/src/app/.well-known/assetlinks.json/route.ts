/**
 * App Links (store apps step 7): tapped links to this site open the Android app when it is installed. The signing
 * certificate's SHA-256 comes from Vercel env ANDROID_SHA256 (Play Console › App integrity); without it this is a 404.
 */
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const sha = process.env.ANDROID_SHA256?.trim();
  if (!sha) return new Response('Not found', { status: 404 });
  return Response.json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: 'com.golfformatclub.app', sha256_cert_fingerprints: sha.split(',').map((s) => s.trim()).filter(Boolean) },
  }]);
}
