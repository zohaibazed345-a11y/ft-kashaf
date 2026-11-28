import { NextResponse } from 'next/server';

const MAX_TTS_CHARS = 240;

function mapBcp47ToTtsLang(rawLang: string): string {
  const cleaned = (rawLang || 'en').trim().toLowerCase();
  const primary = cleaned.split(/[-_]/)[0] || 'en';
  const supported = new Set([
    'en', 'ur', 'ar', 'hi', 'pa', 'bn', 'id', 'ms', 'tl', 'tr',
    'fr', 'es', 'de', 'ru', 'uz', 'tg', 'fa', 'ps', 'sd', 'ta', 'te', 'ml',
  ]);
  if (supported.has(primary)) {
    // Google Translate TTS uses 'ur' for Urdu, 'ar' for Arabic, 'pa' for Punjabi, etc.
    if (primary === 'ps' || primary === 'sd') return 'ur';
    return primary;
  }
  return 'en';
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const text = (url.searchParams.get('text') || '').trim().slice(0, MAX_TTS_CHARS);
    const lang = mapBcp47ToTtsLang(url.searchParams.get('lang') || 'en');
    const gender = (url.searchParams.get('gender') || 'male').trim().toLowerCase();

    if (!text) {
      return NextResponse.json({ error: 'text query parameter is required' }, { status: 400 });
    }

    const ttsSpeed = gender === 'male' ? '0.96' : '1.0';
    const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&ttsspeed=${ttsSpeed}&q=${encodeURIComponent(text)}`;
    const upstream = await fetch(ttsUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36',
        Accept: 'audio/mpeg, audio/*;q=0.9',
      },
      cache: 'no-store',
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `TTS upstream failed (HTTP ${upstream.status})` },
        { status: 502 }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=3600',
        'X-TTS-Gender': gender === 'male' ? 'male' : 'default',
      },
    });
  } catch {
    return NextResponse.json({ error: 'TTS generation failed' }, { status: 500 });
  }
}
