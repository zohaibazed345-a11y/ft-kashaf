import { NextResponse } from 'next/server';

const MAX_TTS_CHARS = 240;

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const text = (url.searchParams.get('text') || '').trim().slice(0, MAX_TTS_CHARS);

    if (!text) {
      return NextResponse.json({ error: 'text query parameter is required' }, { status: 400 });
    }

    // Lock spoken TTS output strictly to English Male voice profile
    const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&ttsspeed=0.96&q=${encodeURIComponent(text)}`;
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
        'X-TTS-Lang': 'en-US',
        'X-TTS-Gender': 'male',
      },
    });
  } catch {
    return NextResponse.json({ error: 'TTS generation failed' }, { status: 500 });
  }
}
