import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import {
  classifyPassportVisaType,
  extractTextFromPdfBuffer,
  isLikelyGarbageText,
  isVerifiedExtractedPassenger,
  mergeVerifiedPassengers,
  needsReverification,
  normalizeNationality,
  normalizePassportNo,
  parsePassengersAndTripFromText,
  sanitizeCleanText,
  type ExtractedPassenger,
  type ExtractedTripMetadata,
} from '@/lib/passengers/extractor';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_BATCH_FILES = 6;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

const GEMINI_CANDIDATE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-flash-latest',
] as const;

// Track models that explicitly returned 404 (not found on endpoint) so temporary 429 rate limits NEVER demote gemini-3.5-flash-lite
const unavailableGeminiModels404 = new Set<string>();

/**
 * Alternate-day automatic API key rotation:
 * - Even UTC day (0): GEMINI_API_KEY first -> fallback to GEMINI_API_KEY_2 on 429/quota/auth failure
 * - Odd UTC day (1):  GEMINI_API_KEY_2 first -> fallback to GEMINI_API_KEY on 429/quota/auth failure
 * Never logs or exposes secret values.
 */
function getRotatedGeminiApiKeys(): string[] {
  const key1 = process.env.GEMINI_API_KEY?.trim() || '';
  const key2 = process.env.GEMINI_API_KEY_2?.trim() || '';
  const dayParity = Math.floor(Date.now() / 86_400_000) % 2;
  const ordered = dayParity === 0 ? [key1, key2] : [key2, key1];
  const unique: string[] = [];
  for (const k of ordered) {
    if (k && !unique.includes(k)) {
      unique.push(k);
    }
  }
  return unique;
}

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

    // Sort: gemini-3.5-flash-lite -> gemini-3.5-flash -> 3.8-flash -> flash -> other gemini models
    const rankModel = (name: string): number => {
      const lower = name.toLowerCase();
      if (lower.includes('3.5-flash-lite')) return 0;
      if (lower.includes('3.5-flash')) return 1;
      if (lower.includes('flash-lite')) return 2;
      if (lower.includes('3.8-flash')) return 3;
      if (lower.includes('flash')) return 4;
      if (lower.includes('gemini')) return 5;
      return 6;
    };

    return valid
      .filter((name) => name.toLowerCase().includes('gemini'))
      .sort((a, b) => rankModel(a) - rankModel(b))
      .slice(0, 6);
  } catch {
    return [];
  }
}

const AI_EXTRACTION_PROMPT = `Extract ALL clearly legible passenger records from the provided Passport, Visa, Iqama, or Travel Document(s) (up to 45; never pad).
CAMERA ORIENTATION, LIGHTING & MRZ CROSS-VERIFICATION:
- Driver photos may be ROTATED 90°, 180°, or 270° (sideways or upside-down), skewed at an angle, captured in dim vehicle lighting, or have flash/screen glare. Mentally rotate each document upright before reading.
- Always cross-verify the 2-line Passport MRZ (Machine Readable Zone: P<XXXSURNAME<<GIVEN<<< and Line 2 passport number + 3-letter country code + check digits) against the Visual Inspection Zone (VIZ) for 100% exact spelling, passport number, and nationality.
- Support multilingual text (English, Arabic العربية, Urdu, Russian/Cyrillic, Tajik, Uzbek, Turkish, Malay/Indonesian).
STRICT ANTI-HALLUCINATION & ACCURACY RULES:
1. Extract ONLY characters and fields clearly visible and legible in the document. NEVER invent, guess, extrapolate, or fabricate names, passport numbers, nationalities, dates, or visa types if blurry, dark, cropped, or unreadable.
2. If an image/document (or a specific numbered [Document #i] in a batch) is too blurry, dark, glared, or cropped to read both passenger name + passport/ID number with certainty, omit it, increment "unreadableCount", and include its 1-based index in "unreadableIndices".
3. Extract the EXACT passport/ID number (5-12 alphanumeric chars from Passport No / Document No / رقم الجواز / MRZ line 2).
4. Extract the passenger's OWN nationality ONLY from Nationality / Citizen / الجنسية / MRZ country code (expand TJK->Tajikistan, UZB->Uzbekistan, PAK->Pakistan, IND->India, IDN->Indonesia, EGY->Egypt, TUR->Turkey, GBR->United Kingdom, USA->United States). NEVER copy Saudi Arabia from the visa header, embassy, sponsor, hotel, or address.
5. Set "documentType" to "VISA" for visa documents (keeping the EXACT printed visa type: UMRAH, TOURIST, TOURIST VISIT, VISIT, FAMILY VISIT, BUSINESS, HAJJ, TRANSIT, WORK, MEDICAL) or "PASSPORT" for standalone passports/Iqama ("RESIDENT" if Saudi Iqama, "TOURIST VISIT" if GCC/US/UK/EU resident or valid used US/UK/Schengen visa, otherwise "-").
6. Set "confidence" to "HIGH" ONLY when both fullName and passportNo are clearly legible, otherwise "LOW". Include 1-based "sourceIndex" when documents are numbered [Document #1], [Document #2], etc.
Return ONLY valid JSON:
{"documentType":"VISA|PASSPORT","unreadableCount":0,"unreadableIndices":[],"passengers":[{"sourceIndex":1,"fullName":"string","passportNo":"string","nationality":"string","visaType":"string","documentType":"VISA|PASSPORT","confidence":"HIGH|LOW"}],"extractedTrip":{"customerName":null,"originCity":null,"destinationCity":null,"tripDate":null,"tripTime":null}}`;

const REVERIFICATION_PROMPT = `Targeted Verification Pass: Mentally orient this passport/visa/Iqama upright (handling 90°/180°/270° rotation, low light, or glare) and cross-verify the 2-line MRZ against printed labels for EACH passenger independently.
STRICT RULES:
1. NEVER guess or invent unreadable characters. Only return fields clearly visible in MRZ lines (P<XXX... and Line 2) or explicit labels (Passport No / رقم الجواز, Nationality / الجنسية, Visa Type / نوع التأشيرة).
2. Never copy nationality or visaType from another passenger or from Saudi visa/embassy/hotel headers.
3. Expand 3-letter ISO codes (TJK->Tajikistan, UZB->Uzbekistan, IDN->Indonesia, PAK->Pakistan, EGY->Egypt, IND->India, TUR->Turkey).
4. Set "documentType" to "VISA" for visa documents (preserving printed visa type) or "PASSPORT" for standalone passports/Iqama ("RESIDENT" if Saudi Iqama, "TOURIST VISIT" if GCC/US/UK/EU resident or valid US/UK/Schengen visa).
Return ONLY valid JSON:
{"documentType":"VISA|PASSPORT","unreadableCount":0,"unreadableIndices":[],"passengers":[{"sourceIndex":1,"fullName":"string","passportNo":"string","nationality":"string","visaType":"string","documentType":"VISA|PASSPORT","confidence":"HIGH|LOW"}],"extractedTrip":{"customerName":null,"originCity":null,"destinationCity":null,"tripDate":null,"tripTime":null}}`;

function inferMimeType(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const lowerName = (file.name || '').toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.heic')) return 'image/heic';
  if (lowerName.endsWith('.heif')) return 'image/heif';
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.csv')) return 'text/csv';
  if (lowerName.endsWith('.txt')) return 'text/plain';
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

function sanitizeTripField(val: unknown, maxLen = 120): string | undefined {
  if (val === null || val === undefined) return undefined;
  const cleaned = sanitizeCleanText(String(val));
  if (
    !cleaned ||
    cleaned.length < 2 ||
    /^(null|undefined|unknown|unreadable|none|n\/?a|-)$/i.test(cleaned) ||
    isLikelyGarbageText(cleaned)
  ) {
    return undefined;
  }
  return cleaned.slice(0, maxLen);
}

function sanitizeAiResult(
  raw: unknown,
  rawContext?: string
): {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
  rejectedCount: number;
  verifiedSourceIndices: number[];
  unreadableIndices: number[];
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

  let rejectedCount =
    typeof obj.unreadableCount === 'number' && obj.unreadableCount > 0
      ? Math.floor(obj.unreadableCount)
      : 0;

  const unreadableIndexSet = new Set<number>();
  if (Array.isArray(obj.unreadableIndices)) {
    for (const idx of obj.unreadableIndices) {
      const n = Number(idx);
      if (Number.isInteger(n) && n >= 1) unreadableIndexSet.add(n);
    }
  }
  const verifiedSourceIndexSet = new Set<number>();

  const passengers: ExtractedPassenger[] = [];
  for (const p of rawPassengers.slice(0, 45)) {
    const item = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const srcIdx = Number(item.sourceIndex);
    const confidence = String(item.confidence ?? 'HIGH').trim().toUpperCase();
    if (confidence === 'LOW') {
      rejectedCount += 1;
      if (Number.isInteger(srcIdx) && srcIdx >= 1) unreadableIndexSet.add(srcIdx);
      continue;
    }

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
    const rawNationality = item.nationality ?? item.country ?? '';
    const rawVisa = item.visaType ?? item.visa_type ?? item.visa ?? '';

    const normPassport = normalizePassportNo(String(rawPassport));
    const normNat = normalizeNationality(String(rawNationality));
    const normVisa = sanitizeCleanText(String(rawVisa)).toUpperCase();
    const docType = String(item.documentType ?? obj.documentType ?? '')
      .trim()
      .toUpperCase();
    const isVisaDoc = docType === 'VISA';
    const hasExplicitVisa = Boolean(
      normVisa &&
        normVisa !== '-' &&
        !/^(NULL|UNDEFINED|UNKNOWN|NONE|N\/?A)$/i.test(normVisa)
    );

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

    const candidate: ExtractedPassenger = {
      fullName: sanitizeCleanText(String(rawName)),
      passportNo: normPassport,
      nationality: normNat || '-',
      visaType: finalVisa || '-',
    };

    if (!isVerifiedExtractedPassenger(candidate)) {
      rejectedCount += 1;
      if (Number.isInteger(srcIdx) && srcIdx >= 1) unreadableIndexSet.add(srcIdx);
      continue;
    }

    if (Number.isInteger(srcIdx) && srcIdx >= 1) {
      verifiedSourceIndexSet.add(srcIdx);
      unreadableIndexSet.delete(srcIdx);
    }
    passengers.push(candidate);
  }

  const rawTrip = (
    obj.extractedTrip && typeof obj.extractedTrip === 'object'
      ? obj.extractedTrip
      : {}
  ) as Record<string, unknown>;

  const customerName = sanitizeTripField(rawTrip.customerName);
  const originCity = sanitizeTripField(rawTrip.originCity);
  const destinationCity = sanitizeTripField(rawTrip.destinationCity);
  const tripDate = sanitizeTripField(rawTrip.tripDate, 30);
  const tripTime = sanitizeTripField(rawTrip.tripTime, 20);

  const extractedTrip: ExtractedTripMetadata = {
    ...(customerName ? { customerName } : {}),
    ...(originCity ? { originCity } : {}),
    ...(destinationCity ? { destinationCity } : {}),
    ...(tripDate ? { tripDate } : {}),
    ...(tripTime ? { tripTime } : {}),
  };

  return {
    passengers,
    extractedTrip,
    rejectedCount,
    verifiedSourceIndices: Array.from(verifiedSourceIndexSet),
    unreadableIndices: Array.from(unreadableIndexSet),
  };
}

interface GeminiInlineMedia {
  mimeType: string;
  base64Data: string;
  fileName?: string;
}

async function tryGeminiExtraction(
  mediaParts: GeminiInlineMedia[],
  promptText: string = AI_EXTRACTION_PROMPT,
  rawContext?: string
): Promise<{
  result: {
    passengers: ExtractedPassenger[];
    extractedTrip: ExtractedTripMetadata;
    rejectedCount: number;
    verifiedSourceIndices: number[];
    unreadableIndices: number[];
  } | null;
  modelUsed?: string;
  keySlot?: number;
  diagnostic?: string;
}> {
  const apiKeys = getRotatedGeminiApiKeys();
  if (apiKeys.length === 0) return { result: null };

  const errors: string[] = [];
  const baseModels = GEMINI_CANDIDATE_MODELS.filter(
    (m) => !unavailableGeminiModels404.has(m)
  );
  const modelsToTry: string[] =
    baseModels.length > 0 ? [...baseModels] : [...GEMINI_CANDIDATE_MODELS];

  const attemptWithKeyAndModel = async (
    apiKey: string,
    model: string,
    useJsonMode = true
  ): Promise<{
    status: number;
    result: {
      passengers: ExtractedPassenger[];
      extractedTrip: ExtractedTripMetadata;
      rejectedCount: number;
      verifiedSourceIndices: number[];
      unreadableIndices: number[];
    } | null;
  }> => {
    const parts: Array<Record<string, unknown>> = [{ text: promptText }];
    mediaParts.forEach((m, idx) => {
      if (mediaParts.length > 1) {
        parts.push({
          text: `[Document #${idx + 1}: ${m.fileName || `file_${idx + 1}`}]`,
        });
      }
      parts.push({ inlineData: { mimeType: m.mimeType, data: m.base64Data } });
    });

    const timeoutMs = mediaParts.length > 1 ? 18000 : 11000;
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: useJsonMode
            ? { responseMimeType: 'application/json', temperature: 0.0 }
            : { temperature: 0.0 },
        }),
        signal:
          typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
            ? AbortSignal.timeout(timeoutMs)
            : undefined,
      }
    );

    if (!res.ok) {
      if (useJsonMode && res.status === 400) {
        return attemptWithKeyAndModel(apiKey, model, false);
      }
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: { message?: string; status?: string };
      };
      const msg = errBody.error?.message ?? errBody.error?.status ?? `HTTP ${res.status}`;
      errors.push(`${model}[key#${apiKeys.indexOf(apiKey) + 1}]: ${res.status} ${msg.slice(0, 120)}`);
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
    return { status: 200, result: sanitized };
  };

  // Key-first failover per model tier: try active day's primary key first, and on 503 / 429 /
  // timeout / quota / auth failure, immediately retry the SAME model on the alternate API key
  // before downgrading to the next fallback model.
  for (const model of modelsToTry) {
    let modelNotFound = false;
    for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
      const key = apiKeys[kIdx];
      if (!key) continue;
      try {
        const attempt = await attemptWithKeyAndModel(key, model);
        if (attempt.result) {
          return {
            result: attempt.result,
            modelUsed: model,
            keySlot: kIdx + 1,
          };
        }
        if (attempt.status === 404) {
          unavailableGeminiModels404.add(model);
          modelNotFound = true;
          break; // 404 is model-level; move to next model tier
        }
        // If only 1 key is configured and model returned transient 503, do one quick 250ms retry on same model before downgrading
        if (attempt.status === 503 && apiKeys.length === 1) {
          await new Promise((r) => setTimeout(r, 250));
          const retry503 = await attemptWithKeyAndModel(key, model);
          if (retry503.result) {
            return {
              result: retry503.result,
              modelUsed: model,
              keySlot: 1,
            };
          }
        }
        // On 503, 429, 401, 403, or >=500: immediately fail over to alternate API key on the exact same model
        continue;
      } catch (err: unknown) {
        errors.push(
          `${model}[key#${kIdx + 1}]: ${err instanceof Error ? err.message : 'timeout/network error'}`
        );
        // Timeout / network error on key 1 -> immediately retry same model on key 2
        continue;
      }
    }
    if (modelNotFound) continue;
  }

  // Dynamic model discovery fallback if hardcoded models returned 404
  if (apiKeys[0]) {
    const discovered = await discoverAvailableGeminiFlashModels(apiKeys[0]);
    for (const model of discovered) {
      if (modelsToTry.includes(model)) continue;
      for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
        const key = apiKeys[kIdx];
        if (!key) continue;
        try {
          const attempt = await attemptWithKeyAndModel(key, model);
          if (attempt.result) {
            return {
              result: attempt.result,
              modelUsed: model,
              keySlot: kIdx + 1,
            };
          }
          if (attempt.status === 404) break;
        } catch (err: unknown) {
          errors.push(
            `${model}: ${err instanceof Error ? err.message : 'parse/network error'}`
          );
        }
      }
    }
  }

  return {
    result: null,
    diagnostic: errors.length > 0 ? `Gemini: ${errors[0]}` : undefined,
  };
}

const GROQ_VISION_MODELS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
] as const;

const GROQ_TEXT_MODELS = [
  'qwen/qwen3.8-27b',
  'qwen/qwen3-32b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.1-8b-instant',
] as const;

let cachedWinningGroqTextModel: string | null = null;

async function tryGroqVisionExtraction(
  base64Data: string,
  mimeType: string
): Promise<{
  result: {
    passengers: ExtractedPassenger[];
    extractedTrip: ExtractedTripMetadata;
    rejectedCount: number;
  } | null;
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
          temperature: 0.0,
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
            ? AbortSignal.timeout(8500)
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
            ? 'No verified passengers could be read clearly from image.'
            : undefined,
      };
    } catch (err: unknown) {
      lastDiagnostic = `Groq vision error: ${err instanceof Error ? err.message : 'timeout/network'}`;
    }
  }
  return { result: null, diagnostic: lastDiagnostic };
}

async function tryGroqTextExtraction(rawText: string): Promise<{
  result: {
    passengers: ExtractedPassenger[];
    extractedTrip: ExtractedTripMetadata;
    rejectedCount: number;
  } | null;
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
          temperature: 0.0,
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
            ? AbortSignal.timeout(8000)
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

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN', 'DRIVER']);

    const geminiKeys = getRotatedGeminiApiKeys();
    const hasGeminiKey = geminiKeys.length > 0;
    const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());

    const formData = await request.formData();
    const batchEntries = formData
      .getAll('files')
      .filter((f): f is File => f instanceof File);
    const singleFile = formData.get('file');
    const ocrText = formData.get('ocrText');

    // A. Multi-Image Batch Upload (3–4 images per multimodal Gemini 3.5 Flash-Lite call)
    if (batchEntries.length > 0) {
      const slice = batchEntries.slice(0, MAX_BATCH_FILES);
      const mediaParts: GeminiInlineMedia[] = [];
      for (const f of slice) {
        if (f.size > MAX_FILE_BYTES) continue;
        const mt = inferMimeType(f);
        if (!mt.startsWith('image/')) continue;
        const buf = Buffer.from(await f.arrayBuffer());
        mediaParts.push({
          mimeType: mt,
          base64Data: buf.toString('base64'),
          fileName: f.name || 'image.jpg',
        });
      }

      if (mediaParts.length === 0) {
        return NextResponse.json(
          { error: 'No valid image files in batch' },
          { status: 400 }
        );
      }

      if (hasGeminiKey) {
        const geminiBatch = await tryGeminiExtraction(mediaParts, AI_EXTRACTION_PROMPT);
        if (geminiBatch.result && geminiBatch.result.passengers.length > 0) {
          const verifiedIdxSet = new Set(geminiBatch.result.verifiedSourceIndices);
          const explicitUnreadableSet = new Set(geminiBatch.result.unreadableIndices);
          const unreadableFiles: string[] = [];

          mediaParts.forEach((m, idx) => {
            const docNum = idx + 1;
            const name = m.fileName || `Photo ${docNum}`;
            if (
              explicitUnreadableSet.has(docNum) ||
              (verifiedIdxSet.size > 0 && !verifiedIdxSet.has(docNum))
            ) {
              unreadableFiles.push(name);
            }
          });

          const unverifiedCount = Math.max(
            unreadableFiles.length,
            geminiBatch.result.rejectedCount,
            mediaParts.length > geminiBatch.result.passengers.length && verifiedIdxSet.size === 0
              ? mediaParts.length - geminiBatch.result.passengers.length
              : 0
          );
          return NextResponse.json({
            ok: true,
            passengers: geminiBatch.result.passengers,
            extractedTrip: geminiBatch.result.extractedTrip,
            unverifiedCount,
            unreadableFiles,
            method: `gemini:${geminiBatch.modelUsed ?? 'gemini-3.5-flash-lite'}:batch`,
          });
        }
      }

      // Fallback per-image via Groq Vision if Gemini rate-limited or unavailable
      const fallbackPassengers: ExtractedPassenger[] = [];
      const fallbackTrip: ExtractedTripMetadata = {};
      const unreadableFiles: string[] = [];
      for (let i = 0; i < mediaParts.length; i++) {
        const part = mediaParts[i];
        if (!part) continue;
        const gv = await tryGroqVisionExtraction(part.base64Data, part.mimeType);
        if (gv.result && gv.result.passengers.length > 0) {
          fallbackPassengers.push(...gv.result.passengers);
          Object.assign(fallbackTrip, gv.result.extractedTrip);
        } else {
          unreadableFiles.push(part.fileName || `Photo ${i + 1}`);
        }
      }

      return NextResponse.json({
        ok: true,
        passengers: fallbackPassengers.slice(0, 45),
        extractedTrip: fallbackTrip,
        unverifiedCount: unreadableFiles.length,
        unreadableFiles,
        needsClientOcr: fallbackPassengers.length === 0,
        method: fallbackPassengers.length > 0 ? 'groq:vision_batch' : 'batch_needs_ocr',
      });
    }

    // B. Text / Client OCR Text Submission
    if (typeof ocrText === 'string' && ocrText.trim().length > 0 && !(singleFile instanceof File)) {
      if (hasGeminiKey) {
        const geminiTxt = await tryGeminiExtraction(
          [],
          `${AI_EXTRACTION_PROMPT}\n\nText:\n${ocrText.slice(0, 12000)}`,
          ocrText
        );
        if (geminiTxt.result && geminiTxt.result.passengers.length > 0) {
          return NextResponse.json({
            ok: true,
            passengers: geminiTxt.result.passengers,
            extractedTrip: geminiTxt.result.extractedTrip,
            unverifiedCount: geminiTxt.result.rejectedCount,
            method: `gemini:${geminiTxt.modelUsed ?? 'gemini-3.5-flash-lite'}`,
          });
        }
      }

      const groqOcr = await tryGroqTextExtraction(ocrText);
      if (groqOcr.result && groqOcr.result.passengers.length > 0) {
        const activeMethod = `groq:${cachedWinningGroqTextModel ?? 'text'}`;
        return NextResponse.json({
          ok: true,
          passengers: groqOcr.result.passengers,
          extractedTrip: groqOcr.result.extractedTrip,
          unverifiedCount: groqOcr.result.rejectedCount,
          method: activeMethod,
        });
      }

      const parsed = parsePassengersAndTripFromText(ocrText);
      const verifiedParsed = parsed.passengers.filter((p) => isVerifiedExtractedPassenger(p));
      return NextResponse.json({
        ok: true,
        passengers: verifiedParsed,
        extractedTrip: parsed.extractedTrip,
        unverifiedCount: parsed.passengers.length - verifiedParsed.length,
        method: 'ocr_text_parser',
        diagnostic:
          verifiedParsed.length === 0
            ? 'Could not verify legible passenger name & passport number from text.'
            : undefined,
      });
    }

    if (!(singleFile instanceof File)) {
      return NextResponse.json(
        { error: 'Missing file in multipart/form-data' },
        { status: 400 }
      );
    }

    if (singleFile.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'File exceeds maximum allowed size of 10 MB' },
        { status: 413 }
      );
    }

    const mimeType = inferMimeType(singleFile);
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            'Unsupported file type. Upload JPEG, PNG, WebP, PDF, CSV, or TXT.',
        },
        { status: 415 }
      );
    }

    const buffer = Buffer.from(await singleFile.arrayBuffer());
    const base64Data = buffer.toString('base64');
    const extractedPdfOrRawText =
      mimeType === 'application/pdf'
        ? extractTextFromPdfBuffer(buffer)
        : mimeType === 'text/plain' || mimeType === 'text/csv'
          ? buffer.toString('utf8')
          : undefined;

    // 1. PRIMARY: Gemini (gemini-3.5-flash-lite first + alternate-day key rotation)
    let geminiDiagnostic: string | undefined;
    if (hasGeminiKey) {
      const geminiPrimary =
        mimeType === 'text/plain' || mimeType === 'text/csv'
          ? await tryGeminiExtraction(
              [],
              `${AI_EXTRACTION_PROMPT}\n\nText:\n${(extractedPdfOrRawText ?? '').slice(0, 12000)}`,
              extractedPdfOrRawText
            )
          : await tryGeminiExtraction(
              [{ mimeType, base64Data }],
              AI_EXTRACTION_PROMPT,
              extractedPdfOrRawText
            );
      geminiDiagnostic = geminiPrimary.diagnostic;

      if (geminiPrimary.result && geminiPrimary.result.passengers.length > 0) {
        let finalPassengers = geminiPrimary.result.passengers;
        let reverified = false;

        if (
          extractedPdfOrRawText &&
          finalPassengers.some((p) => needsReverification(p, extractedPdfOrRawText))
        ) {
          const detParsed = parsePassengersAndTripFromText(extractedPdfOrRawText);
          const verifiedDet = detParsed.passengers.filter((p) =>
            isVerifiedExtractedPassenger(p)
          );
          if (verifiedDet.length > 0) {
            finalPassengers = mergeVerifiedPassengers(
              finalPassengers,
              verifiedDet,
              extractedPdfOrRawText
            ).filter((p) => isVerifiedExtractedPassenger(p));
            reverified = true;
          }
        }

        return NextResponse.json({
          ok: true,
          passengers: finalPassengers,
          extractedTrip: geminiPrimary.result.extractedTrip,
          unverifiedCount: geminiPrimary.result.rejectedCount,
          method: `gemini:${geminiPrimary.modelUsed ?? 'gemini-3.5-flash-lite'}`,
          reverified,
        });
      }
    }

    // 2. FALLBACK: Groq Vision / Groq Text (qwen/qwen3.8-27b -> qwen3-32b -> llama-4-scout)
    let groqDiagnostic: string | undefined;
    if (mimeType.startsWith('image/')) {
      const groqVision = await tryGroqVisionExtraction(base64Data, mimeType);
      groqDiagnostic = groqVision.diagnostic;
      if (groqVision.result && groqVision.result.passengers.length > 0) {
        return NextResponse.json({
          ok: true,
          passengers: groqVision.result.passengers,
          extractedTrip: groqVision.result.extractedTrip,
          unverifiedCount: groqVision.result.rejectedCount,
          method: 'groq:vision_fallback',
        });
      }
    } else if (extractedPdfOrRawText && extractedPdfOrRawText.trim().length >= 20) {
      const groqTxt = await tryGroqTextExtraction(extractedPdfOrRawText);
      groqDiagnostic = groqTxt.diagnostic;
      if (groqTxt.result && groqTxt.result.passengers.length > 0) {
        return NextResponse.json({
          ok: true,
          passengers: groqTxt.result.passengers,
          extractedTrip: groqTxt.result.extractedTrip,
          unverifiedCount: groqTxt.result.rejectedCount,
          method: `groq:${cachedWinningGroqTextModel ?? 'text'}`,
        });
      }
    }

    const combinedDiagnostic =
      geminiDiagnostic ??
      groqDiagnostic ??
      (!hasGeminiKey && !hasGroqKey
        ? 'Neither GEMINI_API_KEY nor GROQ_API_KEY is configured.'
        : undefined);

    // 3. FALLBACK: Deterministic text parser (only verified rows with valid name + passport)
    if (extractedPdfOrRawText !== undefined) {
      const parsed = parsePassengersAndTripFromText(extractedPdfOrRawText);
      const verifiedParsed = parsed.passengers.filter((p) =>
        isVerifiedExtractedPassenger(p)
      );
      if (mimeType === 'application/pdf' && verifiedParsed.length === 0) {
        return NextResponse.json({
          ok: true,
          passengers: [],
          extractedTrip: {},
          method: 'pdf_needs_ocr',
          needsClientOcr: true,
          diagnostic:
            combinedDiagnostic ?? 'Scanned PDF detected; running on-device OCR.',
        });
      }
      return NextResponse.json({
        ok: true,
        passengers: verifiedParsed,
        extractedTrip: verifiedParsed.length > 0 ? parsed.extractedTrip : {},
        unverifiedCount: parsed.passengers.length - verifiedParsed.length,
        method: mimeType === 'application/pdf' ? 'pdf_text_parser' : 'text_parser',
        diagnostic:
          verifiedParsed.length === 0
            ? 'Document text was unclear or missing valid passport numbers. Please re-scan or enter manually.'
            : combinedDiagnostic,
      });
    }

    return NextResponse.json({
      ok: true,
      passengers: [],
      extractedTrip: {},
      unverifiedCount: 1,
      unreadableFiles: [singleFile.name || 'image'],
      needsClientOcr: true,
      method: 'unverified_image',
      diagnostic:
        combinedDiagnostic ??
        'Image was unclear or missing a legible name & passport number.',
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
    });
  }
}
