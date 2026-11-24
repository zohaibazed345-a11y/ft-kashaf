import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import {
  classifyPassportVisaType,
  extractTextFromPdfBuffer,
  mergeVerifiedPassengers,
  needsReverification,
  normalizeNationality,
  normalizePassportNo,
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
  'audio/ogg',
  'audio/opus',
  'audio/mpeg',
  'audio/mp4',
  'audio/m4a',
  'audio/wav',
  'audio/webm',
]);

const GEMINI_CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.0-flash',
] as const;

let cachedWinningGeminiModel: string | null = null;

async function discoverAvailableGeminiFlashModels(
  apiKey: string
): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const valid = (data.models ?? [])
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => (m.name as string).replace(/^models\//, ''));

    // Prefer flash models first, then any other gemini models
    const flashModels = valid.filter((name) => name.toLowerCase().includes('flash'));
    const otherGemini = valid.filter(
      (name) =>
        !name.toLowerCase().includes('flash') && name.toLowerCase().includes('gemini')
    );
    return [...flashModels, ...otherGemini].slice(0, 6);
  } catch {
    return [];
  }
}

const AI_EXTRACTION_PROMPT = `Extract ALL passenger records from this Passport, Visa, Iqama, or Travel Document (up to 45; if 1 document return 1, never pad).
IMPORTANT:
- Extract the EXACT passport number (5-12 alphanumeric chars from Passport No / Document No / رقم الجواز / MRZ line 2). Never leave blank if visible.
- Extract the passenger's OWN nationality ONLY from Nationality / Citizen / الجنسية / MRZ country code (e.g. Tajikistan, Uzbekistan, Pakistan, India, Indonesia, Turkey, Egypt; expand TJK->Tajikistan, UZB->Uzbekistan). NEVER copy Saudi Arabia from the visa header, embassy, sponsor, hotel, or address.
- Set "documentType" to "VISA" if this is a visa document, or "PASSPORT" if it is a standalone passport/residency document.
- If "documentType" is "VISA", extract the EXACT visa type printed on the visa (e.g. UMRAH, TOURIST, VISIT, FAMILY VISIT, BUSINESS, HAJJ, TRANSIT, WORK, MEDICAL).
- If "documentType" is "PASSPORT":
  1) If Saudi resident / Iqama -> "RESIDENT"
  2) If GCC (Bahrain/Kuwait/Oman/Qatar/UAE) resident, US Green Card, UK ILR/Settled Status, EU permanent resident, or valid used US/UK/Schengen visit/business visa -> "TOURIST VISIT"
  3) Otherwise return "-" so the server applies the 72-country TOURIST VISIT / UMRAH rule.
Return ONLY valid JSON:
{"documentType":"VISA|PASSPORT","passengers":[{"fullName":"string","passportNo":"string","nationality":"string","visaType":"string","documentType":"VISA|PASSPORT"}],"extractedTrip":{"customerName":null,"originCity":null,"destinationCity":null,"tripDate":null,"tripTime":null}}`;

const REVERIFICATION_PROMPT = `Targeted Verification Pass: Carefully re-read this passport/visa/Iqama document and verify EACH passenger's exact fields independently.
RULES:
1. Check MRZ lines (P<XXX... and Line 2 passport + 3-letter country code) and explicit labels (Passport No / رقم الجواز, Nationality / الجنسية, Visa Type / نوع التأشيرة).
2. Never copy nationality or visaType from another passenger or from Saudi visa/embassy/hotel headers.
3. Expand 3-letter ISO codes (TJK->Tajikistan, UZB->Uzbekistan, IDN->Indonesia, PAK->Pakistan, EGY->Egypt, IND->India, TUR->Turkey).
4. Set "documentType" to "VISA" for visa documents (keeping the exact printed visa type) or "PASSPORT" for standalone passports/Iqama ("RESIDENT" if Saudi Iqama, "TOURIST VISIT" if GCC/US/UK/EU resident or valid US/UK/Schengen visa).
Return ONLY valid JSON:
{"documentType":"VISA|PASSPORT","passengers":[{"fullName":"string","passportNo":"string","nationality":"string","visaType":"string","documentType":"VISA|PASSPORT"}],"extractedTrip":{"customerName":null,"originCity":null,"destinationCity":null,"tripDate":null,"tripTime":null}}`;

function inferMimeType(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const lowerName = (file.name || '').toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.csv')) return 'text/csv';
  if (lowerName.endsWith('.txt')) return 'text/plain';
  if (lowerName.endsWith('.ogg') || lowerName.endsWith('.opus')) return 'audio/ogg';
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  if (lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) return 'audio/m4a';
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.webm')) return 'audio/webm';
  return rawType || 'application/octet-stream';
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function parseJsonSafely(rawText: string): unknown {
  const cleaned = extractJsonText(rawText);
  try {
    return JSON.parse(cleaned);
  } catch {
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(cleaned.slice(objStart, objEnd + 1));
    }
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      return JSON.parse(cleaned.slice(arrStart, arrEnd + 1));
    }
    throw new Error('Could not parse JSON block from model response');
  }
}

function sanitizeAiResult(
  raw: unknown,
  rawContext?: string
): {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
} {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let rawPassengers: unknown[] = [];

  if (Array.isArray(obj.passengers)) {
    rawPassengers = obj.passengers;
  } else if (Array.isArray(obj.data)) {
    rawPassengers = obj.data;
  } else if (Array.isArray(raw)) {
    rawPassengers = raw;
  } else if (obj.fullName || obj.name || obj.passportNo || obj.passportNumber) {
    rawPassengers = [obj];
  }

  const passengers: ExtractedPassenger[] = rawPassengers
    .slice(0, 45)
    .map((p) => {
      const item = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      const rawName =
        item.fullName ??
        item.name ??
        item.passengerName ??
        item.passenger_name ??
        item.full_name ??
        '';
      const rawPassport =
        item.passportNo ??
        item.passportNumber ??
        item.passport_no ??
        item.passport_number ??
        item.passport ??
        item.documentNo ??
        '';
      const rawNationality =
        item.nationality ?? item.country ?? '';
      const rawVisa =
        item.visaType ?? item.visa_type ?? item.visa ?? '';

      const normPassport = normalizePassportNo(String(rawPassport));
      const normNat = normalizeNationality(String(rawNationality));
      const normVisa = sanitizeCleanText(String(rawVisa)).toUpperCase();
      const docType = String(item.documentType ?? obj.documentType ?? '')
        .trim()
        .toUpperCase();
      const isVisaDoc = docType === 'VISA';
      const hasExplicitVisa = Boolean(normVisa && normVisa !== '-');

      let finalVisa = normVisa;
      if (isVisaDoc) {
        finalVisa = hasExplicitVisa
          ? normVisa
          : normNat || rawContext
            ? classifyPassportVisaType(normNat, rawContext)
            : '-';
      } else if (normVisa === 'RESIDENT' || normVisa === 'TOURIST VISIT') {
        finalVisa = normVisa;
      } else if (docType === 'PASSPORT' || !hasExplicitVisa) {
        finalVisa = classifyPassportVisaType(normNat, rawContext);
      } else {
        finalVisa = normVisa;
      }

      return {
        fullName: sanitizeCleanText(String(rawName)),
        passportNo: normPassport,
        nationality: normNat || '-',
        visaType: finalVisa || '-',
      };
    })
    .filter((p) => p.fullName.length >= 2);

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
  mimeType: string,
  promptText: string = AI_EXTRACTION_PROMPT,
  rawContext?: string
): Promise<{
  result: { passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null;
  modelUsed?: string;
  diagnostic?: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { result: null };

  const errors: string[] = [];
  const tried = new Set<string>();
  const modelsToTry: string[] = cachedWinningGeminiModel
    ? [cachedWinningGeminiModel, ...GEMINI_CANDIDATE_MODELS]
    : [...GEMINI_CANDIDATE_MODELS];

  const attemptModel = async (model: string, useJsonMode = true): Promise<{
    status: number;
    result: { passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null;
  }> => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: promptText },
                { inlineData: { mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: useJsonMode
            ? { responseMimeType: 'application/json', temperature: 0.1 }
            : { temperature: 0.1 },
        }),
        signal:
          typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? AbortSignal.timeout(10000)
            : undefined,
      }
    );

    if (!res.ok) {
      if (useJsonMode && (res.status === 400 || res.status === 404)) {
        return attemptModel(model, false);
      }
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; status?: string };
      };
      const msg = errBody.error?.message ?? errBody.error?.status ?? `HTTP ${res.status}`;
      errors.push(`${model}: ${res.status} ${msg}`);
      return { status: res.status, result: null };
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      errors.push(`${model}: empty response`);
      return { status: 200, result: null };
    }

    const parsedJson = parseJsonSafely(text);
    const sanitized = sanitizeAiResult(parsedJson, rawContext);
    if (sanitized.passengers.length === 0) {
      errors.push(`${model}: returned 200 with 0 passengers`);
    }
    return { status: 200, result: sanitized };
  };

  let saw404 = false;
  for (const model of modelsToTry) {
    if (tried.has(model)) continue;
    tried.add(model);
    try {
      const attempt = await attemptModel(model);
      if (attempt.result) {
        cachedWinningGeminiModel = model;
        return { result: attempt.result, modelUsed: model };
      }
      if (attempt.status === 401 || attempt.status === 403) {
        break;
      }
      if (attempt.status === 404) {
        saw404 = true;
      }
    } catch (err: unknown) {
      errors.push(
        `${model}: ${err instanceof Error ? err.message : 'parse/network error'}`
      );
    }
  }

  // Dynamic model discovery fallback if hardcoded models returned 404
  if (saw404) {
    const discovered = await discoverAvailableGeminiFlashModels(apiKey);
    for (const model of discovered) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        const attempt = await attemptModel(model);
        if (attempt.result) {
          cachedWinningGeminiModel = model;
          return { result: attempt.result, modelUsed: model };
        }
        if (attempt.status === 401 || attempt.status === 403) {
          break;
        }
      } catch (err: unknown) {
        errors.push(
          `${model}: ${err instanceof Error ? err.message : 'parse/network error'}`
        );
      }
    }
  }

  return {
    result: null,
    diagnostic: errors.length > 0 ? `Gemini error: ${errors[0]}` : undefined,
  };
}

const GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
] as const;

const GROQ_TEXT_MODELS = [
  'llama-3.1-8b-instant',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
] as const;

let cachedWinningGroqTextModel: string | null = null;

async function tryGroqVisionExtraction(
  base64Data: string,
  mimeType: string
): Promise<{
  result: { passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null;
  diagnostic?: string;
}> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey || !mimeType.startsWith('image/')) return { result: null };

  let lastDiagnostic: string | undefined;
  for (const model of GROQ_VISION_MODELS) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 950,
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
        signal:
          typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? AbortSignal.timeout(7500)
            : undefined,
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: { message?: string; code?: string };
        };
        lastDiagnostic = `Groq vision ${res.status}: ${errBody.error?.message ?? 'request failed'}`;
        if (
          res.status === 404 ||
          res.status === 400 ||
          errBody.error?.code === 'model_decommissioned'
        ) {
          continue;
        }
        return { result: null, diagnostic: lastDiagnostic };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        lastDiagnostic = 'Groq vision returned empty response';
        continue;
      }

      const sanitized = sanitizeAiResult(parseJsonSafely(content));
      return {
        result: sanitized,
        diagnostic:
          sanitized.passengers.length === 0
            ? 'Groq vision returned 0 passengers'
            : undefined,
      };
    } catch (err: unknown) {
      lastDiagnostic = `Groq vision error: ${err instanceof Error ? err.message : 'timeout/network'}`;
    }
  }
  return { result: null, diagnostic: lastDiagnostic };
}

async function tryGroqTextExtraction(rawText: string): Promise<{
  result: { passengers: ExtractedPassenger[]; extractedTrip: ExtractedTripMetadata } | null;
  diagnostic?: string;
}> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey || rawText.trim().length < 15) return { result: null };

  const candidates: string[] = cachedWinningGroqTextModel
    ? [
        cachedWinningGroqTextModel,
        ...GROQ_TEXT_MODELS.filter((m) => m !== cachedWinningGroqTextModel),
      ]
    : [...GROQ_TEXT_MODELS];

  let lastDiagnostic: string | undefined;
  for (const model of candidates) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 950,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: `${AI_EXTRACTION_PROMPT}\n\nText:\n${rawText.slice(0, 10000)}`,
            },
          ],
        }),
        signal:
          typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? AbortSignal.timeout(7500)
            : undefined,
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: { message?: string; code?: string };
        };
        lastDiagnostic = `Groq text ${model} (${res.status}): ${errBody.error?.message ?? 'request failed'}`;
        if (
          res.status === 404 ||
          res.status === 400 ||
          errBody.error?.code === 'model_decommissioned'
        ) {
          if (cachedWinningGroqTextModel === model) {
            cachedWinningGroqTextModel = null;
          }
          continue;
        }
        return { result: null, diagnostic: lastDiagnostic };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) continue;

      const sanitized = sanitizeAiResult(parseJsonSafely(content), rawText);
      cachedWinningGroqTextModel = model;
      return {
        result: sanitized,
        diagnostic: undefined,
      };
    } catch (err: unknown) {
      lastDiagnostic = `Groq text ${model}: ${err instanceof Error ? err.message : 'timeout/network'}`;
      continue;
    }
  }

  return { result: null, diagnostic: lastDiagnostic };
}

async function tryGroqWhisperTranscription(
  file: File
): Promise<{ transcript: string | null; diagnostic?: string }> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) {
    return { transcript: null, diagnostic: 'GROQ_API_KEY is not configured for voice transcription.' };
  }

  try {
    const fd = new FormData();
    fd.append('file', file, file.name || 'voice.ogg');
    fd.append('model', 'whisper-large-v3-turbo');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: fd,
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(12000)
          : undefined,
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        transcript: null,
        diagnostic: `Groq Whisper ${res.status}: ${errBody.error?.message ?? 'transcription failed'}`,
      };
    }

    const json = (await res.json()) as { text?: string };
    const text = (json.text ?? '').trim();
    return text
      ? { transcript: text }
      : { transcript: null, diagnostic: 'Groq Whisper returned empty transcript' };
  } catch (err: unknown) {
    return {
      transcript: null,
      diagnostic: `Groq Whisper error: ${err instanceof Error ? err.message : 'timeout/network'}`,
    };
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
    return sanitizeAiResult(JSON.parse(extractJsonText(content)));
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN', 'DRIVER']);

    const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const formData = await request.formData();
    const file = formData.get('file');
    const ocrText = formData.get('ocrText');

    if (typeof ocrText === 'string' && ocrText.trim().length > 0 && !(file instanceof File)) {
      const groqOcr = await tryGroqTextExtraction(ocrText);
      if (groqOcr.result && groqOcr.result.passengers.length > 0) {
        const activeMethod = `groq:${cachedWinningGroqTextModel ?? 'text'}`;
        return NextResponse.json({
          ok: true,
          passengers: groqOcr.result.passengers,
          extractedTrip: groqOcr.result.extractedTrip,
          method: activeMethod,
          debug: {
            method: activeMethod,
            hasGroqKey,
            hasGeminiKey,
            ocrTextLength: ocrText.trim().length,
          },
        });
      }

      const parsed = parsePassengersAndTripFromText(ocrText);
      return NextResponse.json({
        ok: true,
        passengers: parsed.passengers,
        extractedTrip: parsed.extractedTrip,
        method: 'ocr_text_parser',
        diagnostic: groqOcr.diagnostic,
        debug: {
          method: 'ocr_text_parser',
          hasGroqKey,
          hasGeminiKey,
          groqStatus: groqOcr.diagnostic,
          ocrTextLength: ocrText.trim().length,
        },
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

    const mimeType = inferMimeType(file);
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            'Unsupported file type. Upload JPEG, PNG, WebP, PDF, CSV, TXT, OGG, MP3, M4A, WAV, or WEBM.',
        },
        { status: 415 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64Data = buffer.toString('base64');

    let groqDiagnostic: string | undefined;

    // 0. Audio / Voice Note: transcribe via Groq Whisper then extract passengers
    if (mimeType.startsWith('audio/')) {
      const whisper = await tryGroqWhisperTranscription(file);
      if (whisper.transcript) {
        const groqAudio = await tryGroqTextExtraction(whisper.transcript);
        if (groqAudio.result && groqAudio.result.passengers.length > 0) {
          return NextResponse.json({
            ok: true,
            passengers: groqAudio.result.passengers,
            extractedTrip: groqAudio.result.extractedTrip,
            transcript: whisper.transcript,
            method: 'groq:whisper+text',
          });
        }
        const parsedAudio = parsePassengersAndTripFromText(whisper.transcript);
        return NextResponse.json({
          ok: true,
          passengers: parsedAudio.passengers,
          extractedTrip: parsedAudio.extractedTrip,
          transcript: whisper.transcript,
          method: 'groq:whisper+parser',
        });
      }
      return NextResponse.json({
        ok: true,
        passengers: [],
        extractedTrip: {},
        method: 'groq:whisper_failed',
        diagnostic: whisper.diagnostic ?? 'Could not transcribe audio file',
      });
    }

    // 1. Primary: Fast Groq extraction (Vision for images, Text LLM for clean PDF/CSV/TXT)
    if (mimeType.startsWith('image/')) {
      const groqVision = await tryGroqVisionExtraction(base64Data, mimeType);
      groqDiagnostic = groqVision.diagnostic;
      if (groqVision.result && groqVision.result.passengers.length > 0) {
        let finalPassengers = groqVision.result.passengers;
        let finalMethod = 'groq:llama-4-scout-17b-16e-instruct';
        let reverified = false;

        if (hasGeminiKey && finalPassengers.some((p) => needsReverification(p))) {
          const geminiVerify = await tryGeminiExtraction(
            base64Data,
            mimeType,
            REVERIFICATION_PROMPT
          );
          if (geminiVerify.result && geminiVerify.result.passengers.length > 0) {
            finalPassengers = mergeVerifiedPassengers(
              finalPassengers,
              geminiVerify.result.passengers
            );
            finalMethod = `groq+gemini_verified:${geminiVerify.modelUsed ?? 'flash'}`;
            reverified = true;
          }
        }

        return NextResponse.json({
          ok: true,
          passengers: finalPassengers,
          extractedTrip: groqVision.result.extractedTrip,
          method: finalMethod,
          reverified,
        });
      }
    } else if (mimeType === 'application/pdf') {
      const pdfText = extractTextFromPdfBuffer(buffer);
      if (pdfText.trim().length >= 20) {
        const groqPdf = await tryGroqTextExtraction(pdfText);
        groqDiagnostic = groqPdf.diagnostic;
        if (groqPdf.result && groqPdf.result.passengers.length > 0) {
          let finalPassengers = groqPdf.result.passengers;
          let finalMethod = `groq:${cachedWinningGroqTextModel ?? 'text'}`;
          let reverified = false;

          if (finalPassengers.some((p) => needsReverification(p, pdfText))) {
            const detParsed = parsePassengersAndTripFromText(pdfText);
            if (detParsed.passengers.length > 0) {
              finalPassengers = mergeVerifiedPassengers(
                finalPassengers,
                detParsed.passengers,
                pdfText
              );
              reverified = true;
            }
            if (hasGeminiKey && finalPassengers.some((p) => needsReverification(p, pdfText))) {
              const geminiVerify = await tryGeminiExtraction(
                base64Data,
                mimeType,
                REVERIFICATION_PROMPT,
                pdfText
              );
              if (geminiVerify.result && geminiVerify.result.passengers.length > 0) {
                finalPassengers = mergeVerifiedPassengers(
                  finalPassengers,
                  geminiVerify.result.passengers,
                  pdfText
                );
                finalMethod = `${finalMethod}+gemini_verified`;
                reverified = true;
              }
            }
          }

          return NextResponse.json({
            ok: true,
            passengers: finalPassengers,
            extractedTrip: groqPdf.result.extractedTrip,
            method: finalMethod,
            reverified,
          });
        }
      }
    } else if (mimeType === 'text/plain' || mimeType === 'text/csv') {
      const rawText = buffer.toString('utf8');
      const groqTxt = await tryGroqTextExtraction(rawText);
      groqDiagnostic = groqTxt.diagnostic;
      if (groqTxt.result && groqTxt.result.passengers.length > 0) {
        let finalPassengers = groqTxt.result.passengers;
        let reverified = false;
        if (finalPassengers.some((p) => needsReverification(p, rawText))) {
          const detParsed = parsePassengersAndTripFromText(rawText);
          if (detParsed.passengers.length > 0) {
            finalPassengers = mergeVerifiedPassengers(
              finalPassengers,
              detParsed.passengers,
              rawText
            );
            reverified = true;
          }
        }
        return NextResponse.json({
          ok: true,
          passengers: finalPassengers,
          extractedTrip: groqTxt.result.extractedTrip,
          method: `groq:${cachedWinningGroqTextModel ?? 'text'}`,
          reverified,
        });
      }
    }

    // 2. Fallback: Gemini Vision / Multimodal PDF extraction if GEMINI_API_KEY is configured
    const geminiAttempt = await tryGeminiExtraction(base64Data, mimeType);
    if (geminiAttempt.result && geminiAttempt.result.passengers.length > 0) {
      return NextResponse.json({
        ok: true,
        passengers: geminiAttempt.result.passengers,
        extractedTrip: geminiAttempt.result.extractedTrip,
        method: `gemini:${geminiAttempt.modelUsed ?? 'flash'}`,
      });
    }

    // 3. Fallback: OpenAI Vision if configured (for images)
    const openAiResult = await tryOpenAiExtraction(base64Data, mimeType);
    if (openAiResult && openAiResult.passengers.length > 0) {
      return NextResponse.json({
        ok: true,
        passengers: openAiResult.passengers,
        extractedTrip: openAiResult.extractedTrip,
        method: 'openai_vision',
      });
    }

    const combinedDiagnostic =
      groqDiagnostic ??
      geminiAttempt.diagnostic ??
      (!hasGroqKey && !hasGeminiKey
        ? 'Neither GROQ_API_KEY nor GEMINI_API_KEY is set on server.'
        : undefined);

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
        diagnostic:
          combinedDiagnostic ?? 'No passengers extracted for this image.',
        debug: {
          method: 'no_ai_key_for_image',
          hasGroqKey,
          hasGeminiKey,
          groqStatus: groqDiagnostic ?? 'none',
          geminiStatus: geminiAttempt.diagnostic ?? 'empty_result',
          ocrTextLength: 0,
        },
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
        diagnostic:
          combinedDiagnostic ??
          'Scanned PDF detected; running on-device OCR.',
        debug: {
          method: 'pdf_needs_ocr',
          hasGroqKey,
          hasGeminiKey,
          groqStatus: groqDiagnostic ?? 'none',
          geminiStatus: geminiAttempt.diagnostic ?? 'empty_result',
          ocrTextLength: fallbackText.length,
        },
      });
    }

    return NextResponse.json({
      ok: true,
      passengers: parsed.passengers,
      extractedTrip: parsed.extractedTrip,
      method,
      diagnostic: combinedDiagnostic,
      debug: {
        method,
        hasGroqKey,
        hasGeminiKey,
        groqStatus: groqDiagnostic ?? 'ok',
        geminiStatus: geminiAttempt.diagnostic ?? 'ok',
        ocrTextLength: fallbackText.length,
      },
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    const errMsg = err instanceof Error ? err.message : 'Unexpected extraction error';
    return NextResponse.json({
      ok: true,
      passengers: [],
      extractedTrip: {},
      method: 'server_error_fallback',
      needsClientOcr: true,
      diagnostic: `Server extraction fallback: ${errMsg}`,
      debug: {
        method: 'server_error_fallback',
        error: errMsg,
      },
    });
  }
}
