'use client';

import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import type {
  ExtractedPassenger,
  ExtractedTripMetadata,
} from '@/lib/passengers/extractor';

const CLIENT_FAKE_PASSPORT_RE =
  /^(0{5,}|1{5,}|2{5,}|9{5,}|X{5,}|A{5,}|12345\d*|ABCDEF\d*|SAMPLE\d*|TEST\d*|UNKNOWN|UNREADABLE|ILLEGIBLE|NONE|NULL)$/i;

const CLIENT_PLACEHOLDER_NAME_RE =
  /^(passenger\s*\d*|unknown(\s+passenger)?|unreadable|illegible|not\s+clear|blurry|john\s+doe|jane\s+doe|sample(\s+name)?|test(\s+user|\s+passenger)?|example|null|undefined|none|n\/?a|img[\s_\-]?\d*|dsc[\s_\-]?\d*|pxl[\s_\-]?\d*|whatsapp\s+image.*|screenshot.*|scan[\s_\-]?\d*|document[\s_\-]?\d*)$/i;

/**
 * Strict client-side anti-hallucination guard: rejects any passenger missing a
 * real name or a valid 5–12 char alphanumeric passport/ID number.
 */
export function isClientVerifiedPassenger(p: ExtractedPassenger): boolean {
  if (!p) return false;
  const name = (p.fullName || '').trim();
  if (name.length < 3 || name.length > 80) return false;
  if (name.includes('<<<') || CLIENT_PLACEHOLDER_NAME_RE.test(name)) return false;
  const letters = name.match(/[A-Za-z\u0600-\u06FF]/g)?.length ?? 0;
  if (letters < 3) return false;

  const passClean = (p.passportNo || '').replace(/[\s\-<]/g, '').toUpperCase();
  if (
    !passClean ||
    passClean === '-' ||
    passClean.length < 5 ||
    passClean.length > 12 ||
    !/\d/.test(passClean) ||
    !/^[A-Z0-9]+$/.test(passClean) ||
    CLIENT_FAKE_PASSPORT_RE.test(passClean)
  ) {
    return false;
  }
  return true;
}

function clientNeedsFieldOcr(p: ExtractedPassenger): boolean {
  if (!isClientVerifiedPassenger(p)) return true;
  const natMissing = !p.nationality || p.nationality.trim() === '' || p.nationality === '-';
  const visaMissing = !p.visaType || p.visaType.trim() === '' || p.visaType === '-';
  return natMissing || visaMissing;
}

function mergeClientVerifiedPassengers(
  primary: ExtractedPassenger[],
  verified: ExtractedPassenger[]
): ExtractedPassenger[] {
  if (verified.length === 0) return primary;
  if (primary.length === 0) return verified;
  return primary.map((p) => {
    const pPass = (p.passportNo || '').replace(/[\s\-<]/g, '').toUpperCase();
    const pName = p.fullName.trim().toLowerCase();
    const match =
      verified.find(
        (v) => pPass.length >= 5 && (v.passportNo || '').replace(/[\s\-<]/g, '').toUpperCase() === pPass
      ) ??
      verified.find((v) => {
        const vName = v.fullName.trim().toLowerCase();
        return vName === pName || (pName.length >= 4 && (vName.includes(pName) || pName.includes(vName)));
      }) ??
      (primary.length === 1 && verified.length === 1 ? verified[0] : undefined);
    if (!match) return p;

    const isPrimaryGenericVisa =
      !p.visaType || p.visaType === '-' || p.visaType.toUpperCase() === 'UMRAH';
    const isVerifiedSpecificVisa =
      match.visaType === 'RESIDENT' || match.visaType === 'TOURIST VISIT';
    const finalVisa =
      !p.visaType || p.visaType === '-' || (isPrimaryGenericVisa && isVerifiedSpecificVisa)
        ? match.visaType
        : p.visaType;

    return {
      fullName: p.fullName.length < 3 && match.fullName.length >= 3 ? match.fullName : p.fullName,
      passportNo: p.passportNo && p.passportNo !== '-' ? p.passportNo : match.passportNo,
      nationality: p.nationality && p.nationality !== '-' ? p.nationality : match.nationality,
      visaType: finalVisa,
    };
  });
}

export interface ClientExtractResult {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
  method: string;
  unverifiedCount?: number;
  unreadableFiles?: string[];
  diagnostic?: string;
  error?: string;
}

function getAuthHeaders(): HeadersInit {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = {};
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

/**
 * Adaptive luminance/contrast normalization (auto-levels histogram stretch + mild S-curve contrast)
 * for underexposed (dark cabin), shadowed, or flash-glare phone photos.
 */
function enhanceCanvasForOcr(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  if (width <= 0 || height <= 0) return;
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const hist = new Uint32Array(256);
    const step = 16; // Sample every 4th pixel (4 channels * 4) for sub-millisecond histogram
    let samples = 0;
    let lumSum = 0;

    for (let i = 0; i < data.length; i += step) {
      const lum = Math.round(
        0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      );
      hist[lum] += 1;
      lumSum += lum;
      samples += 1;
    }
    if (samples < 64) return;

    const meanLum = lumSum / samples;
    const lowTarget = samples * 0.04;
    const highTarget = samples * 0.96;
    let acc = 0;
    let pLow = 0;
    let pHigh = 255;

    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= lowTarget) {
        pLow = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= highTarget) {
        pHigh = v;
        break;
      }
    }

    const dynamicRange = pHigh - pLow;
    const needsBoost =
      meanLum < 110 || meanLum > 205 || dynamicRange < 135;
    if (!needsBoost || dynamicRange < 12) return;

    // Build 256-entry lookup table: auto-levels stretch + gamma lift (for dark photos) + mild contrast S-curve
    const gamma = meanLum < 95 ? 0.78 : meanLum > 210 ? 1.16 : 0.94;
    const lut = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      let norm = (v - pLow) / dynamicRange;
      if (norm < 0) norm = 0;
      if (norm > 1) norm = 1;
      norm = Math.pow(norm, gamma);
      // Mild contrast S-curve (keeps dark MRZ ink crisp without clipping midtones)
      const curved = norm < 0.5
        ? 0.5 * Math.pow(2 * norm, 1.08)
        : 1 - 0.5 * Math.pow(2 * (1 - norm), 1.08);
      lut[v] = Math.max(0, Math.min(255, Math.round(curved * 255)));
    }

    for (let i = 0; i < data.length; i += 4) {
      data[i] = lut[data[i]];
      data[i + 1] = lut[data[i + 1]];
      data[i + 2] = lut[data[i + 2]];
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore tainted canvas / memory edge cases and keep original drawImage
  }
}

/**
 * Resizes image to max 1600px (preserving aspect ratio), applies adaptive low-light/glare
 * contrast enhancement, and encodes as crisp 0.85 JPEG while preserving original reference name.
 */
async function compressImageFile(
  file: File,
  maxWidth = 1600,
  quality = 0.85
): Promise<File> {
  const isImageLike =
    file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
  if (!isImageLike || typeof document === 'undefined') {
    return file;
  }
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = imgUrl;
    });

    const maxDim = Math.max(img.width, img.height);
    const scale = maxDim > maxWidth ? maxWidth / maxDim : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    enhanceCanvasForOcr(ctx, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    );
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'upload';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

let cachedTesseractWorker: Promise<import('tesseract.js').Worker> | null = null;

async function getReusableTesseractWorker(): Promise<import('tesseract.js').Worker> {
  if (!cachedTesseractWorker) {
    cachedTesseractWorker = (async () => {
      try {
        const Tesseract = await import('tesseract.js');
        return await Tesseract.createWorker('eng');
      } catch (err) {
        cachedTesseractWorker = null;
        throw err;
      }
    })();
  }
  return cachedTesseractWorker;
}

/**
 * Renders up to 10 pages of a scanned/multi-page PDF at high DPI (2.2x scale, capped at 1800px)
 * with adaptive contrast normalization for sharp visual OCR.
 */
async function renderPdfPagesToJpegFiles(
  file: File,
  onProgress?: (status: string) => void
): Promise<File[]> {
  try {
    onProgress?.('Rendering multi-page PDF at high DPI...');
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await Promise.race([
      pdfjsLib.getDocument({ data: arrayBuffer }).promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PDF render timeout')), 12000)
      ),
    ]);
    const maxPages = Math.min(pdf.numPages, 10);
    const jpegFiles: File[] = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const maxBaseDim = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.min(2.2, 1800 / maxBaseDim);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;

      try {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        enhanceCanvasForOcr(ctx, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.85)
        );
        if (blob) {
          jpegFiles.push(
            new File([blob], `${file.name} (p.${pageNum})`, { type: 'image/jpeg' })
          );
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return jpegFiles;
  } catch {
    return [];
  }
}

async function parseOcrTextViaApi(
  ocrText: string
): Promise<ClientExtractResult> {
  const formData = new FormData();
  formData.append('ocrText', ocrText);

  const res = await fetch('/api/v1/passengers/extract', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: formData,
  });

  const data = (await res.json()) as {
    passengers?: ExtractedPassenger[];
    extractedTrip?: ExtractedTripMetadata;
    unverifiedCount?: number;
    diagnostic?: string;
    method?: string;
    error?: string;
  };

  if (!res.ok) {
    return {
      passengers: [],
      extractedTrip: {},
      method: 'error',
      error: data.error ?? `HTTP ${res.status}`,
    };
  }

  const verified = (data.passengers ?? []).filter((p) => isClientVerifiedPassenger(p));
  return {
    passengers: verified,
    extractedTrip: verified.length > 0 ? data.extractedTrip ?? {} : {},
    unverifiedCount: data.unverifiedCount ?? 0,
    diagnostic: data.diagnostic,
    method: data.method ?? 'client_tesseract_ocr',
  };
}

export async function extractPassengersFromText(
  text: string
): Promise<ClientExtractResult> {
  return parseOcrTextViaApi(text);
}

async function runLocalTesseractOnImage(imageFile: File): Promise<ClientExtractResult> {
  try {
    const worker = await getReusableTesseractWorker();
    const result = await worker.recognize(imageFile);
    const ocrText = result.data.text ?? '';
    if (ocrText.trim().length < 8) {
      return {
        passengers: [],
        extractedTrip: {},
        unverifiedCount: 1,
        unreadableFiles: [imageFile.name],
        method: 'tesseract_empty',
        diagnostic: 'Image text was too blurry or unclear to verify.',
      };
    }
    const parsed = await parseOcrTextViaApi(ocrText);
    if (parsed.passengers.length === 0) {
      return {
        ...parsed,
        unverifiedCount: 1,
        unreadableFiles: [imageFile.name],
      };
    }
    return parsed;
  } catch {
    cachedTesseractWorker = null;
    return {
      passengers: [],
      extractedTrip: {},
      unverifiedCount: 1,
      unreadableFiles: [imageFile.name],
      method: 'tesseract_failed',
      diagnostic: 'On-device OCR could not read a clear passport/ID.',
    };
  }
}

/**
 * Extracts verified passengers from a single Image, multi-page PDF, or CSV/TXT file.
 * If `alreadyPreprocessed` is true, skips duplicate canvas compression.
 */
export async function extractPassengersFromFile(
  file: File,
  onProgress?: (status: string) => void,
  alreadyPreprocessed = false
): Promise<ClientExtractResult> {
  const isImage =
    file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const displayName = file.name || 'document';

  try {
    let uploadFile = file;
    if (isImage && !alreadyPreprocessed) {
      onProgress?.('Enhancing & optimizing image...');
      uploadFile = await compressImageFile(file, 1600, 0.85);
    }

    onProgress?.('Extracting with Gemini AI...');
    const formData = new FormData();
    formData.append('file', uploadFile);

    const res = await fetch('/api/v1/passengers/extract', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(25000)
          : undefined,
    });

    const data = (await res.json()) as {
      passengers?: ExtractedPassenger[];
      extractedTrip?: ExtractedTripMetadata;
      unverifiedCount?: number;
      unreadableFiles?: string[];
      method?: string;
      needsClientOcr?: boolean;
      diagnostic?: string;
      error?: string;
    };

    if (!res.ok) {
      return {
        passengers: [],
        extractedTrip: {},
        unverifiedCount: 1,
        unreadableFiles: [displayName],
        method: 'error',
        error: data.error ?? `HTTP ${res.status}`,
      };
    }

    const serverPassengers = (data.passengers ?? []).filter((p) =>
      isClientVerifiedPassenger(p)
    );
    const hasMissingFields =
      isImage &&
      serverPassengers.length > 0 &&
      serverPassengers.some((p) => clientNeedsFieldOcr(p));

    if (serverPassengers.length > 0 && !hasMissingFields) {
      return {
        passengers: serverPassengers,
        extractedTrip: data.extractedTrip ?? {},
        unverifiedCount: data.unverifiedCount ?? 0,
        unreadableFiles: data.unreadableFiles ?? [],
        method: data.method ?? 'gemini:gemini-3.5-flash-lite',
        diagnostic: data.diagnostic,
      };
    }

    // Fallback / Enrichment: local Tesseract.js reusing the preprocessed image
    if (isImage) {
      onProgress?.('Verifying with on-device OCR...');
      const ocrRes = await runLocalTesseractOnImage(uploadFile);
      if (serverPassengers.length > 0 && ocrRes.passengers.length > 0) {
        const enriched = mergeClientVerifiedPassengers(
          serverPassengers,
          ocrRes.passengers
        ).filter((p) => isClientVerifiedPassenger(p));
        return {
          passengers: enriched,
          extractedTrip: data.extractedTrip ?? ocrRes.extractedTrip ?? {},
          unverifiedCount: 0,
          unreadableFiles: [],
          method: `${data.method ?? 'gemini'}+ocr_enrich`,
        };
      }
      if (ocrRes.passengers.length > 0) return ocrRes;
      if (serverPassengers.length > 0) {
        return {
          passengers: serverPassengers,
          extractedTrip: data.extractedTrip ?? {},
          unverifiedCount: 0,
          unreadableFiles: [],
          method: data.method ?? 'gemini',
        };
      }
      return {
        passengers: [],
        extractedTrip: {},
        unverifiedCount: 1,
        unreadableFiles: [displayName],
        method: 'unverified_image',
        diagnostic:
          data.diagnostic ??
          ocrRes.diagnostic ??
          'Scan was unclear — no passenger data was auto-filled.',
      };
    }

    // Multi-page Scanned PDF (up to 10 pages at 2.2x high-DPI): process in 3-page chunks!
    if (isPdf && (data.needsClientOcr || serverPassengers.length === 0)) {
      const pageJpegs = await renderPdfPagesToJpegFiles(file, onProgress);
      if (pageJpegs.length > 0) {
        onProgress?.(`Extracting ${pageJpegs.length} PDF page(s)...`);
        const pdfPassengers: ExtractedPassenger[] = [];
        const pdfTrip: ExtractedTripMetadata = {};
        const pdfUnreadable: string[] = [];

        for (let p = 0; p < pageJpegs.length; p += 3) {
          const chunk = pageJpegs.slice(p, p + 3);
          const chunkRes = await extractPreprocessedImageChunk(chunk);
          pdfPassengers.push(...chunkRes.passengers);
          Object.assign(pdfTrip, chunkRes.extractedTrip);
          if (chunkRes.unreadableFiles?.length) {
            pdfUnreadable.push(...chunkRes.unreadableFiles);
          }
        }

        if (pdfPassengers.length > 0) {
          return {
            passengers: pdfPassengers.slice(0, 45),
            extractedTrip: pdfTrip,
            unverifiedCount: pdfUnreadable.length,
            unreadableFiles: pdfUnreadable,
            method: 'gemini:scanned_pdf_pages',
          };
        }
      }
    }

    return {
      passengers: serverPassengers,
      extractedTrip: serverPassengers.length > 0 ? data.extractedTrip ?? {} : {},
      unverifiedCount: serverPassengers.length === 0 ? 1 : 0,
      unreadableFiles: serverPassengers.length === 0 ? [displayName] : [],
      method: data.method ?? 'pdf_text_parser',
      diagnostic: data.diagnostic,
    };
  } catch (err: unknown) {
    return {
      passengers: [],
      extractedTrip: {},
      unverifiedCount: 1,
      unreadableFiles: [displayName],
      method: 'error',
      error: err instanceof Error ? err.message : 'Extraction failed',
    };
  }
}

interface PreprocessedImageItem {
  originalName: string;
  compressedFile: File;
}

/**
 * Sends a 3–4 image chunk in one multimodal request (30s timeout).
 * - If the chunk fails, times out, or returns 0 verified passengers, retries EVERY image
 *   individually via `extractPassengersFromFile` (Gemini single-image -> Tesseract fallback).
 * - If specific filenames in the chunk were marked unreadable, retries ONLY those flagged
 *   images individually once so one tricky sideways/dim photo gets full attention!
 */
async function extractPreprocessedImageChunk(
  chunkFiles: File[],
  originalNames?: string[]
): Promise<ClientExtractResult> {
  const items: PreprocessedImageItem[] = chunkFiles.map((f, i) => ({
    originalName: originalNames?.[i] ?? f.name,
    compressedFile: f,
  }));

  if (items.length === 1 && items[0]) {
    const single = await extractPassengersFromFile(items[0].compressedFile, undefined, true);
    return {
      ...single,
      unreadableFiles:
        single.passengers.length === 0 ? [items[0].originalName] : [],
    };
  }

  try {
    const fd = new FormData();
    for (const it of items) {
      fd.append('files', it.compressedFile, it.originalName);
    }
    const res = await fetch('/api/v1/passengers/extract', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: fd,
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(30000)
          : undefined,
    });
    const data = (await res.json()) as {
      passengers?: ExtractedPassenger[];
      extractedTrip?: ExtractedTripMetadata;
      unverifiedCount?: number;
      unreadableFiles?: string[];
      needsClientOcr?: boolean;
      method?: string;
      diagnostic?: string;
    };

    if (res.ok) {
      const verified = (data.passengers ?? []).filter((p) =>
        isClientVerifiedPassenger(p)
      );
      if (verified.length > 0 && !data.needsClientOcr) {
        const flaggedNames = new Set(data.unreadableFiles ?? []);
        const finalUnreadable: string[] = [];

        // Targeted individual retry ONLY for flagged unreadable files in the chunk
        if (flaggedNames.size > 0 && flaggedNames.size < items.length) {
          for (const it of items) {
            if (!flaggedNames.has(it.originalName)) continue;
            const retrySingle = await extractPassengersFromFile(
              it.compressedFile,
              undefined,
              true
            );
            if (retrySingle.passengers.length > 0) {
              verified.push(...retrySingle.passengers);
            } else {
              finalUnreadable.push(it.originalName);
            }
          }
        } else {
          finalUnreadable.push(...Array.from(flaggedNames));
        }

        return {
          passengers: verified,
          extractedTrip: data.extractedTrip ?? {},
          unverifiedCount: finalUnreadable.length,
          unreadableFiles: finalUnreadable,
          method: data.method ?? 'gemini:batch',
          diagnostic: data.diagnostic,
        };
      }
    }
  } catch {
    // Chunk timed out or failed -> fall through to per-image individual retry below
  }

  // Automatic per-image individual retry (Gemini single-image -> local Tesseract fallback)
  const recovered: ExtractedPassenger[] = [];
  const recoveredTrip: ExtractedTripMetadata = {};
  const unreadableFiles: string[] = [];

  for (const it of items) {
    const single = await extractPassengersFromFile(it.compressedFile, undefined, true);
    if (single.passengers.length > 0) {
      recovered.push(...single.passengers);
      Object.assign(recoveredTrip, single.extractedTrip);
    } else {
      unreadableFiles.push(it.originalName);
    }
  }

  return {
    passengers: recovered,
    extractedTrip: recoveredTrip,
    unverifiedCount: unreadableFiles.length,
    unreadableFiles,
    method: recovered.length > 0 ? 'gemini:individual_retry' : 'unverified_chunk',
    diagnostic:
      recovered.length === 0
        ? 'Could not verify legible passenger details from uploaded scan(s).'
        : undefined,
  };
}

/**
 * Multi-file extraction supporting 7–10+ mixed images & multi-page PDFs:
 * - Adaptive 1600px/0.85 low-light & glare preprocessing
 * - Smart 3-image multimodal chunks with concurrency = 2 (30s timeout per chunk)
 * - Automatic individual per-image retry if any chunk fails or flags a tricky file
 * - Strict zero-guess guard with exact `unreadableFiles` reporting
 */
export async function extractPassengersFromFiles(
  files: File[],
  existingPassengers: ExtractedPassenger[] = [],
  onProgress?: (status: string, completed?: number, total?: number) => void,
  onIncrementalPassengers?: (passengers: ExtractedPassenger[]) => void
): Promise<ClientExtractResult> {
  const merged: ExtractedPassenger[] = [...existingPassengers];
  const seenPassports = new Set<string>(
    existingPassengers
      .map((p) => p.passportNo.trim().toUpperCase())
      .filter((p) => p && p !== '-' && p.length >= 5)
  );
  const mergedTrip: ExtractedTripMetadata = {};
  const methods: string[] = [];
  const allUnreadableFiles: string[] = [];
  let lastDiagnostic: string | undefined;
  let totalUnverified = 0;
  let hitCap = false;

  const total = files.length;
  let completed = 0;
  onProgress?.(total > 1 ? `0 / ${total}` : 'Extracting...', 0, total);

  const imageFiles: File[] = [];
  const otherFiles: File[] = [];
  for (const f of files) {
    if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
      imageFiles.push(f);
    } else {
      otherFiles.push(f);
    }
  }

  const appendVerifiedResult = (res: ClientExtractResult) => {
    if (res.method) methods.push(res.method);
    if (res.unreadableFiles?.length) {
      for (const name of res.unreadableFiles) {
        if (!allUnreadableFiles.includes(name)) {
          allUnreadableFiles.push(name);
        }
      }
    }
    if (res.unverifiedCount) {
      totalUnverified += res.unverifiedCount;
    }
    const diag = res.diagnostic ?? res.error;
    if (diag) lastDiagnostic = diag;

    let addedAny = false;
    for (const p of res.passengers) {
      if (merged.length >= 45) {
        hitCap = true;
        break;
      }
      if (!isClientVerifiedPassenger(p)) {
        totalUnverified += 1;
        continue;
      }
      const key = p.passportNo.trim().toUpperCase();
      if (seenPassports.has(key)) continue;
      seenPassports.add(key);
      merged.push(p);
      addedAny = true;
    }

    if (res.passengers.length > 0) {
      if (res.extractedTrip.customerName && !mergedTrip.customerName) {
        mergedTrip.customerName = res.extractedTrip.customerName;
      }
      if (res.extractedTrip.originCity && !mergedTrip.originCity) {
        mergedTrip.originCity = res.extractedTrip.originCity;
      }
      if (res.extractedTrip.destinationCity && !mergedTrip.destinationCity) {
        mergedTrip.destinationCity = res.extractedTrip.destinationCity;
      }
      if (res.extractedTrip.tripDate && !mergedTrip.tripDate) {
        mergedTrip.tripDate = res.extractedTrip.tripDate;
      }
      if (res.extractedTrip.tripTime && !mergedTrip.tripTime) {
        mergedTrip.tripTime = res.extractedTrip.tripTime;
      }
    }

    if (addedAny && onIncrementalPassengers) {
      onIncrementalPassengers([...merged.slice(0, 45)]);
    }
  };

  // 1. Preprocess images & run smart 3-image chunks with controlled concurrency = 2
  const IMAGE_CHUNK_SIZE = 3;
  const rawChunks: File[][] = [];
  for (let i = 0; i < imageFiles.length; i += IMAGE_CHUNK_SIZE) {
    rawChunks.push(imageFiles.slice(i, i + IMAGE_CHUNK_SIZE));
  }

  let chunkCursor = 0;
  const CHUNK_CONCURRENCY = Math.min(2, Math.max(1, rawChunks.length));
  if (rawChunks.length > 0) {
    await Promise.all(
      Array.from({ length: CHUNK_CONCURRENCY }, async () => {
        while (chunkCursor < rawChunks.length) {
          if (merged.length >= 45) {
            hitCap = true;
            break;
          }
          const cIdx = chunkCursor;
          chunkCursor += 1;
          const rawChunk = rawChunks[cIdx];
          if (!rawChunk || rawChunk.length === 0) continue;

          const originalNames = rawChunk.map((f) => f.name);
          const preprocessed = await Promise.all(
            rawChunk.map((img) => compressImageFile(img, 1600, 0.85))
          );
          const chunkRes = await extractPreprocessedImageChunk(
            preprocessed,
            originalNames
          );
          appendVerifiedResult(chunkRes);
          completed += rawChunk.length;
          onProgress?.(`${completed} / ${total}`, completed, total);
        }
      })
    );
  }

  // 2. Process multi-page PDFs / CSV / TXT with bounded concurrency = 2
  let otherIdx = 0;
  const OTHER_CONCURRENCY = Math.min(2, Math.max(1, otherFiles.length));
  if (otherFiles.length > 0 && !hitCap) {
    await Promise.all(
      Array.from({ length: OTHER_CONCURRENCY }, async () => {
        while (otherIdx < otherFiles.length) {
          if (merged.length >= 45) {
            hitCap = true;
            break;
          }
          const f = otherFiles[otherIdx];
          otherIdx += 1;
          if (!f) continue;
          const res = await extractPassengersFromFile(f);
          appendVerifiedResult(res);
          completed += 1;
          onProgress?.(`${completed} / ${total}`, completed, total);
        }
      })
    );
  }

  const finalUnverified = Math.max(totalUnverified, allUnreadableFiles.length);

  return {
    passengers: merged.slice(0, 45),
    extractedTrip: mergedTrip,
    unverifiedCount: finalUnverified,
    unreadableFiles: allUnreadableFiles,
    method: methods[0] ?? 'gemini:batch',
    diagnostic: hitCap
      ? 'Max 45 passengers per manifest reached'
      : merged.length > existingPassengers.length && finalUnverified === 0
        ? undefined
        : lastDiagnostic,
  };
}
