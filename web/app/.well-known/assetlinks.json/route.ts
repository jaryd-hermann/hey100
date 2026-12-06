import { BUNDLE_ID } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * Android App Links verification.
 * Set ANDROID_SHA256_FINGERPRINTS to comma-separated SHA-256 cert fingerprints
 * (Play App signing key, and optionally the upload key). No colons.
 * Until set, returns an empty list so the route exists without claiming ownership.
 */
export async function GET() {
  const fingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/:/g, '').toUpperCase())
    .filter(Boolean);

  const body = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: BUNDLE_ID,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];

  return new Response(JSON.stringify(body), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
