import { NextResponse } from 'next/server';

const BUILD_TIMESTAMP = new Date().toISOString();

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const current = url.searchParams.get('current')?.trim() || null;

  const webVersion =
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    '2026.11.23-ota2';

  return NextResponse.json(
    {
      webVersion,
      buildTimestamp: BUILD_TIMESTAMP,
      minNativeVersion: '1.0.0',
      forceReload: Boolean(current && current !== webVersion),
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    }
  );
}
