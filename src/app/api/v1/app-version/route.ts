import { NextResponse } from 'next/server';

const BUILD_TIMESTAMP = new Date().toISOString();

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const webVersion =
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
    process.env.VERCEL_DEPLOYMENT_ID ||
    '2026.11.23-ota1';

  const url = new URL(request.url);
  const currentVersion =
    url.searchParams.get('currentVersion')?.trim() ||
    request.headers.get('x-app-version')?.trim() ||
    null;

  const forceReload =
    process.env.FORCE_APP_RELOAD === 'true' ||
    Boolean(currentVersion && currentVersion !== webVersion);

  return NextResponse.json(
    {
      webVersion,
      buildTimestamp: BUILD_TIMESTAMP,
      minNativeVersion: '1.0.0',
      forceReload,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    }
  );
}
