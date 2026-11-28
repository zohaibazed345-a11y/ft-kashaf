import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth/session';
import { AuthError, assertRole } from '@/lib/auth/rbac';
import {
  resolveCheckpointsForRoute,
  type KsaLocation,
} from '@/lib/compliance/ksa-corridors';

const MAX_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB max audio clip

const GEMINI_VOICE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-2.5-flash',
  'gemini-flash-latest',
] as const;

const unavailableVoiceModels404 = new Set<string>();

function getRotatedGeminiApiKeys(): string[] {
  const key1 = process.env.GEMINI_API_KEY?.trim() || '';
  const key2 = process.env.GEMINI_API_KEY_2?.trim() || '';
  const dayParity = Math.floor(Date.now() / 86_400_000) % 2;
  const ordered = dayParity === 0 ? [key1, key2] : [key2, key1];
  const unique: string[] = [];
  for (const k of ordered) {
    if (k && !unique.includes(k)) unique.push(k);
  }
  return unique;
}

export interface VoiceCopilotTripUpdates {
  originCity?: string;
  destinationCity?: string;
  customerName?: string;
  umrahGroupName?: string;
  tripDate?: string;
  tripTime?: string;
  notes?: string;
  borderCrossing?: string;
}

export interface VoicePassengerOperation {
  action: 'add' | 'update' | 'remove';
  index?: number;
  matchName?: string;
  data?: {
    fullName?: string;
    passportNo?: string;
    nationality?: string;
    visaType?: string;
  };
}

export interface VoiceInspectionUpdate {
  markAllOk?: boolean;
  failedItems?: string[];
  inspectionNotes?: string;
}

export interface VoiceCopilotResponse {
  ok: boolean;
  detectedLanguage: string;
  detectedLanguageCode: string;
  transcript: string;
  assistantReply: string;
  tripUpdates: VoiceCopilotTripUpdates;
  passengerOperations: VoicePassengerOperation[];
  inspectionUpdate: VoiceInspectionUpdate;
  resolvedCheckpoints: KsaLocation[];
  missingFields: string[];
  readyToSign: boolean;
  modelUsed?: string;
}

interface DraftSnapshot {
  originCity?: string;
  destinationCity?: string;
  borderCrossing?: string;
  checkpointName?: string;
  customerName?: string;
  umrahGroupName?: string;
  tripDate?: string;
  tripTime?: string;
  notes?: string;
  passengers?: Array<{
    fullName?: string;
    passportNo?: string;
    nationality?: string;
    visaType?: string;
  }>;
  inspectionChecklist?: Record<string, boolean>;
}

const VALID_INSPECTION_KEYS = new Set([
  'inspFuelGauge',
  'inspTempGauge',
  'inspOilPressure',
  'inspEngineLight',
  'inspAbsLight',
  'inspWarningLights',
  'inspTires',
  'inspHeadlights',
  'inspSignals',
  'inspGlassMirrors',
  'inspNoLeaks',
  'inspFireExtinguisher',
  'inspWarningTriangle',
  'inspFirstAid',
  'inspHammer',
  'inspSeatbelts',
]);

function buildVoiceCopilotPrompt(draft: DraftSnapshot, textCommand?: string): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  return `You are "FT Kashaf Voice Co-Pilot", an expert hands-free AI assistant for Umrah & Saudi Arabia transport drivers filling out a TGA Kashaf manifest.

UNIVERSAL MULTILINGUAL RULE (CRITICAL):
- Automatically understand ANY spoken language or dialect (Urdu, Punjabi, Pashto, Sindhi, Saraiki, any Arabic dialect, English, Hindi, Bengali, Indonesian, Malay, Tagalog, Turkish, French, Persian, or code-switched speech).
- Set "detectedLanguage" to the human-readable language name (e.g. "Urdu", "Punjabi", "Pashto", "Arabic", "English", "Hindi", "Bengali", "Indonesian").
- Set "detectedLanguageCode" to the closest BCP-47 speech code (e.g. "ur-PK", "pa-IN", "ps-AF", "ar-SA", "en-US", "hi-IN", "bn-BD", "id-ID", "ms-MY", "tl-PH", "tr-TR", "fr-FR", "fa-IR").
- Write "assistantReply" in the EXACT SAME LANGUAGE the driver spoke: keep it ultra-concise (1 short natural spoken sentence, max 18 words, plain speech with NO markdown, NO emojis, NO bullet points) so text-to-speech playback is fast and clear inside a noisy vehicle. Confirm what was updated and gently ask for any missing required field.
- Write "transcript" as a clean transcription of what the driver said.

CURRENT KASHAF DRAFT STATE (JSON):
${JSON.stringify(draft)}
Today's date (UTC): ${todayIso}
${textCommand ? `Driver typed/fallback command: "${textCommand}"` : 'Listen carefully to the attached audio recording.'}

STRUCTURED ACTION RULES:
1. "tripUpdates": Only include fields the driver explicitly mentioned or corrected:
   - originCity, destinationCity: ALWAYS accept ANY custom, local, or unlisted location name the driver speaks (any city, town, village, district, hotel, mosque, terminal, highway stop, landmark, or custom place in any language). NEVER force, replace, or snap a spoken custom place into a predefined hub list. Only strip filler prepositions like "from", "to", "se", "tak", "من", "إلى" while preserving the driver's exact spoken place name intact.
   - customerName, umrahGroupName, tripDate (YYYY-MM-DD), tripTime (HH:MM 24h), notes, borderCrossing (optional — only set if the driver explicitly mentions a checkpoint/miqat/border)
2. "passengerOperations": Array of edits to the passenger list:
   - { "action": "add", "data": { "fullName", "passportNo", "nationality", "visaType" } }
   - { "action": "update", "index": 0-based index OR "matchName": "name", "data": { ...only changed fields... } }
   - { "action": "remove", "index": 0-based index OR "matchName": "name" }
   - NEVER invent fake passport numbers. If the driver only gives a name, set passportNo to "-" (or omit on update).
3. "inspectionUpdate":
   - If the driver says the vehicle/bus/van is all good / inspected / ok / "sab theek hai" / "السيارة سليمة", set "markAllOk": true.
   - If the driver reports a defect, list matching keys in "failedItems" from: ${Array.from(VALID_INSPECTION_KEYS).join(', ')} and put details in "inspectionNotes".
4. "missingFields": List any of ["originCity", "destinationCity", "passengers"] that will still be empty after applying your updates.
5. "readyToSign": true if originCity, destinationCity, and at least 1 passenger will be present after applying your updates.

Return ONLY valid raw JSON (no markdown fences):
{
  "detectedLanguage": "string",
  "detectedLanguageCode": "string",
  "transcript": "string",
  "assistantReply": "string",
  "tripUpdates": {},
  "passengerOperations": [],
  "inspectionUpdate": {},
  "missingFields": [],
  "readyToSign": false
}`;
}

function normalizeAudioMimeType(rawMime: string): string {
  const base = (rawMime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/m4a' ||
    base === 'audio/x-m4a' ||
    base === 'audio/ogg' ||
    base === 'audio/wav' ||
    base === 'audio/mpeg' ||
    base === 'audio/aac'
  ) {
    return base === 'audio/m4a' || base === 'audio/x-m4a' ? 'audio/mp4' : base;
  }
  return 'audio/webm';
}

function parseJsonFromGeminiText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function callGeminiVoiceCopilot(params: {
  prompt: string;
  audioBase64?: string;
  audioMimeType?: string;
}): Promise<{ data: Record<string, unknown>; modelUsed: string } | { error: string; status: number }> {
  const apiKeys = getRotatedGeminiApiKeys();
  if (apiKeys.length === 0) {
    return { error: 'Gemini API key is not configured on the server.', status: 503 };
  }

  const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];
  if (params.audioBase64 && params.audioMimeType) {
    parts.push({
      inline_data: {
        mime_type: params.audioMimeType,
        data: params.audioBase64,
      },
    });
  }

  let lastError = 'Voice Co-Pilot failed to process audio';
  let lastStatus = 502;

  for (const model of GEMINI_VOICE_MODELS) {
    if (unavailableVoiceModels404.has(model)) continue;

    // Key-first failover: try active day's key first, then alternate key on 503/429/timeout before stepping down models
    for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
      const apiKey = apiKeys[keyIdx];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 28_000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts }],
              generationConfig: {
                temperature: 0.15,
                responseMimeType: 'application/json',
              },
            }),
          }
        );

        clearTimeout(timeout);

        if (res.status === 404) {
          unavailableVoiceModels404.add(model);
          break;
        }

        if (res.status === 429 || res.status === 503 || res.status === 500 || res.status === 502) {
          lastStatus = res.status;
          lastError = `Gemini ${model} temporarily unavailable (HTTP ${res.status})`;
          continue;
        }

        if (!res.ok) {
          lastStatus = res.status;
          lastError = `Gemini ${model} error (HTTP ${res.status})`;
          continue;
        }

        const json = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text =
          json.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? '')
            .join('\n')
            .trim() ?? '';

        const parsed = parseJsonFromGeminiText(text);
        if (parsed) {
          return { data: parsed, modelUsed: model };
        }
        lastError = `Gemini ${model} returned non-JSON output`;
      } catch (err: unknown) {
        clearTimeout(timeout);
        lastStatus = 504;
        lastError =
          err instanceof Error && err.name === 'AbortError'
            ? `Gemini ${model} timed out`
            : 'Network error contacting Gemini';
      }
    }
  }

  return { error: lastError, status: lastStatus };
}

function cleanSpokenLocationName(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:from|to|at|in|near|via|se|tak|sy|من|إلى|الى|عند)\s+/i, '')
    .replace(/\s+(?:se|tak|sy)$/i, '')
    .trim();
}

export async function POST(request: Request) {
  try {
    assertRole(getSessionFromRequest(request), ['ADMIN', 'DRIVER']);

    const contentType = request.headers.get('content-type') || '';
    let audioBase64: string | undefined;
    let audioMimeType: string | undefined;
    let draft: DraftSnapshot = {};
    let textCommand: string | undefined;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const audioFile = formData.get('audio');
      const draftRaw = formData.get('draft');
      const textRaw = formData.get('textCommand');

      if (typeof draftRaw === 'string' && draftRaw.trim()) {
        try {
          draft = JSON.parse(draftRaw) as DraftSnapshot;
        } catch {
          draft = {};
        }
      }
      if (typeof textRaw === 'string' && textRaw.trim()) {
        textCommand = textRaw.trim();
      }
      if (audioFile instanceof File && audioFile.size > 0) {
        if (audioFile.size > MAX_AUDIO_BYTES) {
          return NextResponse.json(
            { error: 'Audio clip is too large (max 12 MB).' },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await audioFile.arrayBuffer());
        audioBase64 = buf.toString('base64');
        audioMimeType = normalizeAudioMimeType(audioFile.type || 'audio/webm');
      }
    } else {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
      }
      if (typeof body.audioBase64 === 'string' && body.audioBase64.trim()) {
        const cleaned = body.audioBase64.includes(',')
          ? body.audioBase64.split(',')[1] ?? ''
          : body.audioBase64;
        audioBase64 = cleaned.trim();
        audioMimeType = normalizeAudioMimeType(
          typeof body.mimeType === 'string' ? body.mimeType : 'audio/webm'
        );
      }
      if (body.draft && typeof body.draft === 'object') {
        draft = body.draft as DraftSnapshot;
      }
      if (typeof body.textCommand === 'string' && body.textCommand.trim()) {
        textCommand = body.textCommand.trim();
      }
    }

    if (!audioBase64 && !textCommand) {
      return NextResponse.json(
        { error: 'Please provide an audio recording or a text command.' },
        { status: 400 }
      );
    }

    const prompt = buildVoiceCopilotPrompt(draft, textCommand);
    const result = await callGeminiVoiceCopilot({
      prompt,
      audioBase64,
      audioMimeType,
    });

    if ('error' in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    const raw = result.data;
    const rawTrip =
      raw.tripUpdates && typeof raw.tripUpdates === 'object'
        ? (raw.tripUpdates as Record<string, unknown>)
        : {};

    const tripUpdates: VoiceCopilotTripUpdates = {};
    const strField = (k: keyof VoiceCopilotTripUpdates) => {
      const v = rawTrip[k];
      if (typeof v === 'string' && v.trim()) {
        tripUpdates[k] = v.trim();
      }
    };
    strField('originCity');
    strField('destinationCity');
    if (tripUpdates.originCity) {
      tripUpdates.originCity = cleanSpokenLocationName(tripUpdates.originCity) || tripUpdates.originCity;
    }
    if (tripUpdates.destinationCity) {
      tripUpdates.destinationCity = cleanSpokenLocationName(tripUpdates.destinationCity) || tripUpdates.destinationCity;
    }
    strField('customerName');
    strField('umrahGroupName');
    strField('tripDate');
    strField('tripTime');
    strField('notes');
    strField('borderCrossing');

    // Best-effort Saudi checkpoint auto-resolution (never blocks or rejects custom/unlisted locations)
    const effectiveOrigin = tripUpdates.originCity ?? draft.originCity ?? '';
    const effectiveDest = tripUpdates.destinationCity ?? draft.destinationCity ?? '';
    const resolvedCheckpoints =
      effectiveOrigin && effectiveDest
        ? resolveCheckpointsForRoute(effectiveOrigin, effectiveDest)
        : [];

    if (
      (tripUpdates.originCity || tripUpdates.destinationCity) &&
      !tripUpdates.borderCrossing
    ) {
      if (resolvedCheckpoints.length > 0) {
        tripUpdates.borderCrossing = resolvedCheckpoints[0].nameEn;
      }
    }

    const rawOps = Array.isArray(raw.passengerOperations)
      ? raw.passengerOperations
      : [];
    const passengerOperations: VoicePassengerOperation[] = [];
    for (const item of rawOps) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const action = obj.action;
      if (action !== 'add' && action !== 'update' && action !== 'remove') continue;
      const op: VoicePassengerOperation = { action };
      if (typeof obj.index === 'number' && Number.isInteger(obj.index) && obj.index >= 0) {
        op.index = obj.index;
      }
      if (typeof obj.matchName === 'string' && obj.matchName.trim()) {
        op.matchName = obj.matchName.trim();
      }
      if (obj.data && typeof obj.data === 'object') {
        const d = obj.data as Record<string, unknown>;
        op.data = {
          ...(typeof d.fullName === 'string' && d.fullName.trim()
            ? { fullName: d.fullName.trim() }
            : {}),
          ...(typeof d.passportNo === 'string' && d.passportNo.trim()
            ? { passportNo: d.passportNo.trim() }
            : {}),
          ...(typeof d.nationality === 'string' && d.nationality.trim()
            ? { nationality: d.nationality.trim() }
            : {}),
          ...(typeof d.visaType === 'string' && d.visaType.trim()
            ? { visaType: d.visaType.trim() }
            : {}),
        };
      }
      passengerOperations.push(op);
    }

    const rawInsp =
      raw.inspectionUpdate && typeof raw.inspectionUpdate === 'object'
        ? (raw.inspectionUpdate as Record<string, unknown>)
        : {};
    const inspectionUpdate: VoiceInspectionUpdate = {};
    if (typeof rawInsp.markAllOk === 'boolean') {
      inspectionUpdate.markAllOk = rawInsp.markAllOk;
    }
    if (Array.isArray(rawInsp.failedItems)) {
      inspectionUpdate.failedItems = rawInsp.failedItems
        .filter((k): k is string => typeof k === 'string' && VALID_INSPECTION_KEYS.has(k));
    }
    if (typeof rawInsp.inspectionNotes === 'string' && rawInsp.inspectionNotes.trim()) {
      inspectionUpdate.inspectionNotes = rawInsp.inspectionNotes.trim();
    }

    // Compute authoritative missing fields
    const existingPaxCount = Array.isArray(draft.passengers) ? draft.passengers.length : 0;
    const netPaxDelta = passengerOperations.reduce(
      (acc, op) => acc + (op.action === 'add' ? 1 : op.action === 'remove' ? -1 : 0),
      0
    );
    const projectedPaxCount = Math.max(0, existingPaxCount + netPaxDelta);

    const missingFields: string[] = [];
    if (!effectiveOrigin.trim()) missingFields.push('originCity');
    if (!effectiveDest.trim()) missingFields.push('destinationCity');
    if (projectedPaxCount === 0) missingFields.push('passengers');

    const response: VoiceCopilotResponse = {
      ok: true,
      detectedLanguage:
        typeof raw.detectedLanguage === 'string' && raw.detectedLanguage.trim()
          ? raw.detectedLanguage.trim()
          : 'Auto',
      detectedLanguageCode:
        typeof raw.detectedLanguageCode === 'string' && raw.detectedLanguageCode.trim()
          ? raw.detectedLanguageCode.trim()
          : 'en-US',
      transcript: typeof raw.transcript === 'string' ? raw.transcript.trim() : textCommand ?? '',
      assistantReply:
        typeof raw.assistantReply === 'string' && raw.assistantReply.trim()
          ? raw.assistantReply.trim()
          : 'Updated your Kashaf details.',
      tripUpdates,
      passengerOperations,
      inspectionUpdate,
      resolvedCheckpoints,
      missingFields,
      readyToSign: missingFields.length === 0,
      modelUsed: result.modelUsed,
    };

    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Voice Co-Pilot failed' },
      { status: 500 }
    );
  }
}
