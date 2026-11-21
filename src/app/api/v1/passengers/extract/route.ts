import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import {
  extractTextFromPdfBuffer,
  isValidHumanName,
  parsePassengersAndTripFromText,
  sanitizeCleanText,
  type ExtractedPassenger,
  type ExtractedTripMetadata,
} from '@/lib/passengers/extractor';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

const AI_EXTRACTION_PROMPT = `You are an Umrah transport manifest parser for FT International Services (Saudi Arabia).
Extract all passengers (up to 45) and any trip metadata from this image or PDF (which may be a WhatsApp screenshot, Nusuk/Umrah manifest PDF, or passport list).
Return strictly valid JSON with this exact shape:
{
  "passengers": [
    { "fullName": "string", "passportNo": "string", "nationality": "string", "visaType": "UMRAH" }
  ],
  "extractedTrip": {
    "customerName": "string or null",
    "originCity": "string or null",
    "destinationCity": "string or null",
    "tripDate": "YYYY-MM-DD or null",
    "tripTime": "HH:MM or null"
  }
}`;

function sanitizeAiResult(raw: unknown): {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawPassengers = Array.isArray(obj.passengers) ? obj.passengers : [];
  const passengers: ExtractedPassenger[] = rawPassengers
    .slice(0, 45)
    .map((p) => {
      const item = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return {
        fullName: sanitizeCleanText(String(item.fullName ?? '')),
        passportNo: sanitizeCleanText(String(item.passportNo ?? '-')).toUpperCase(),
        nationality: sanitizeCleanText(String(item.nationality ?? 'Pakistan')) || 'Pakistan',
        visaType: sanitizeCleanText(String(item.visaType ?? 'UMRAH')).toUpperCase() || 'UMRAH',
      };
    })
    .filter((p) => isValidHumanName(p.fullName));

  const rawTrip = (
    obj.extractedTrip && typeof obj.extractedTrip === 'object'
      ? obj.extractedTrip
      : {}
  ) as Record<string, unknown>;

  const extractedTrip: ExtractedTripMetadata = {
    ...(rawTrip.customerName ? { customerName: sanitizeCleanText(String(rawTrip.customerName)) } : {}),
    ...(rawTrip.originCity ? { originCity: sanitizeCleanText(String(rawTrip.originCity)) } : {}),
    ...(rawTrip.destinationCity
      ? { destinationCity: sanitizeCleanText(String(rawTrip.destinationCity)) }
      : {}),
    ...(rawTrip.tripDate ? { tripDate: sanitizeCleanText(String(rawTrip.tripDate)) } : {}),
    ...(rawTrip.tripTime ? { tripTime: sanitizeCleanText(String(rawTrip.tripTime)) } : {}),
  };

  return { passengers, extractedTrip };
}

async function tryGeminiExtraction(
  base64Data: string,
  mimeType: string
): Promise<{ passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: AI_EXTRACTION_PROMPT },
                { inlineData: { mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return sanitizeAiResult(JSON.parse(text));
  } catch {
    return null;
  }
}

async function tryOpenAiExtraction(
  base64Data: string,
  mimeType: string
): Promise<{ passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || !mimeType.startsWith('image/')) return null;

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: AI_EXTRACTION_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:${mimeType};base64,${base64Data}` },
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) return null;
    return sanitizeAiResult(JSON.parse(content));
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN', 'DRIVER']);

    const formData = await request.formData();
    const file = formData.get('file');
    const ocrText = formData.get('ocrText');

    if (typeof ocrText === 'string' && ocrText.trim().length > 0 && !(file instanceof File)) {
      const parsed = parsePassengersAndTripFromText(ocrText);
      return NextResponse.json({
        ok: true,
        passengers: parsed.passengers,
        extractedTrip: parsed.extractedTrip,
        method: 'ocr_text_parser',
      });
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Missing file in multipart/form-data' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'File exceeds maximum allowed size of 10 MB' },
        { status: 413 }
      );
    }

    const mimeType = file.type || 'application/octet-stream';
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            'Unsupported file type. Upload JPEG, PNG, WebP, PDF, CSV, or TXT.',
        },
        { status: 415 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64Data = buffer.toString('base64');

    // 1. Try Gemini Vision / Multimodal PDF extraction if configured
    const geminiResult = await tryGeminiExtraction(base64Data, mimeType);
    if (geminiResult && geminiResult.passengers.length > 0) {
      return NextResponse.json({
        ok: true,
        passengers: geminiResult.passengers,
        extractedTrip: geminiResult.extractedTrip,
        method: 'gemini_vision',
      });
    }

    // 2. Try OpenAI Vision if configured (for images)
    const openAiResult = await tryOpenAiExtraction(base64Data, mimeType);
    if (openAiResult && openAiResult.passengers.length > 0) {
      return NextResponse.json({
        ok: true,
        passengers: openAiResult.passengers,
        extractedTrip: openAiResult.extractedTrip,
        method: 'openai_vision',
      });
    }

    // 3. Built-in deterministic fallback parser (PDF text / CSV / TXT / client OCR text)
    let fallbackText = '';
    let method = 'text_parser';

    if (mimeType === 'application/pdf') {
      fallbackText = extractTextFromPdfBuffer(buffer);
      method = 'pdf_text_parser';
    } else if (mimeType === 'text/plain' || mimeType === 'text/csv') {
      fallbackText = buffer.toString('utf8');
      method = 'text_parser';
    } else if (typeof ocrText === 'string' && ocrText.trim().length > 0) {
      fallbackText = ocrText;
      method = 'ocr_text_parser';
    } else {
      return NextResponse.json({
        ok: true,
        passengers: [],
        extractedTrip: {},
        method: 'no_ai_key_for_image',
        hint: 'Configure GEMINI_API_KEY or OPENAI_API_KEY for direct image OCR, or upload a PDF/CSV/TXT file.',
      });
    }

    const parsed = parsePassengersAndTripFromText(fallbackText);
    if (mimeType === 'application/pdf' && parsed.passengers.length === 0) {
      return NextResponse.json({
        ok: true,
        passengers: [],
        extractedTrip: parsed.extractedTrip,
        method: 'pdf_needs_ocr',
        needsClientOcr: true,
      });
    }

    return NextResponse.json({
      ok: true,
      passengers: parsed.passengers,
      extractedTrip: parsed.extractedTrip,
      method,
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to extract passengers from file' },
      { status: 500 }
    );
  }
}
