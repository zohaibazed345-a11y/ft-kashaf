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
 * Downscales large camera photos on canvas (~1560px max dimension, 0.80 JPEG quality)
 * keeping passport MRZ lines and digits crisp while minimizing upload payload.
 */
async function compressImageFile(
  file: File,
  maxWidth = 1560,
  quality = 0.80
): Promise<File> {
  if (!file.type.startsWith('image/') || typeof document === 'undefined') {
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
    const width = Math.round(img.width * scale);
    const height = Math.round(img.height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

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

async function renderPdfPagesToJpegFiles(
  file: File,
  onProgress?: (status: string) => void
): Promise<File[]> {
  try {
    onProgress?.('Preparing scanned PDF...');
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await Promise.race([
      pdfjsLib.getDocument({ data: arrayBuffer }).promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PDF render timeout')), 10000)
      ),
    ]);
    const maxPages = Math.min(pdf.numPages, 3);
    const jpegFiles: File[] = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const scale = Math.min(2.0, 1560 / Math.max(baseViewport.width, baseViewport.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      try {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.80)
        );
        if (blob) {
          jpegFiles.push(
            new File([blob], `${file.name}-p${pageNum}.jpg`, { type: 'image/jpeg' })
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
        method: 'tesseract_empty',
        diagnostic: 'Image text was too blurry or unclear to verify.',
      };
    }
    return await parseOcrTextViaApi(ocrText);
  } catch {
    cachedTesseractWorker = null;
    return {
      passengers: [],
      extractedTrip: {},
      unverifiedCount: 1,
      method: 'tesseract_failed',
      diagnostic: 'On-device OCR could not read a clear passport/ID.',
    };
  }
}

/**
 * Extracts verified passengers from a single Image, PDF, or CSV/TXT file.
 * Never returns guessed or unverified placeholder rows.
 */
export async function extractPassengersFromFile(
  file: File,
  onProgress?: (status: string) => void
): Promise<ClientExtractResult> {
  const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(file.name);
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  try {
    let uploadFile = file;
    if (isImage) {
      onProgress?.('Optimizing image for OCR...');
      uploadFile = await compressImageFile(file, 1560, 0.80);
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
          ? AbortSignal.timeout(22000)
          : undefined,
    });

    const data = (await res.json()) as {
      passengers?: ExtractedPassenger[];
      extractedTrip?: ExtractedTripMetadata;
      unverifiedCount?: number;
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
        method: data.method ?? 'gemini:gemini-3.5-flash-lite',
        diagnostic: data.diagnostic,
      };
    }

    // Fallback / Enrichment: local Tesseract.js reusing the compressed image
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
          unverifiedCount: data.unverifiedCount ?? 0,
          method: `${data.method ?? 'gemini'}+ocr_enrich`,
        };
      }
      if (ocrRes.passengers.length > 0) return ocrRes;
      if (serverPassengers.length > 0) {
        return {
          passengers: serverPassengers,
          extractedTrip: data.extractedTrip ?? {},
          unverifiedCount: data.unverifiedCount ?? 0,
          method: data.method ?? 'gemini',
        };
      }
      return {
        passengers: [],
        extractedTrip: {},
        unverifiedCount: Math.max(1, data.unverifiedCount ?? 1),
        method: 'unverified_image',
        diagnostic:
          data.diagnostic ??
          ocrRes.diagnostic ??
          'Scan was unclear — no passenger data was auto-filled.',
      };
    }

    // Scanned PDF: render pages to 1560px JPEGs and batch them in one call!
    if (isPdf && (data.needsClientOcr || serverPassengers.length === 0)) {
      const pageJpegs = await renderPdfPagesToJpegFiles(file, onProgress);
      if (pageJpegs.length > 0) {
        onProgress?.('Extracting scanned PDF pages...');
        const batchRes = await extractImageBatch(pageJpegs);
        if (batchRes.passengers.length > 0) {
          return {
            ...batchRes,
            method: `${batchRes.method}:scanned_pdf`,
          };
        }
      }
    }

    return {
      passengers: serverPassengers,
      extractedTrip: serverPassengers.length > 0 ? data.extractedTrip ?? {} : {},
      unverifiedCount:
        serverPassengers.length === 0
          ? Math.max(1, data.unverifiedCount ?? 1)
          : data.unverifiedCount ?? 0,
      method: data.method ?? 'pdf_text_parser',
      diagnostic: data.diagnostic,
    };
  } catch (err: unknown) {
    return {
      passengers: [],
      extractedTrip: {},
      unverifiedCount: 1,
      method: 'error',
      error: err instanceof Error ? err.message : 'Extraction failed',
    };
  }
}

async function extractImageBatch(compressedImages: File[]): Promise<ClientExtractResult> {
  if (compressedImages.length === 1 && compressedImages[0]) {
    return extractPassengersFromFile(compressedImages[0]);
  }
  try {
    const fd = new FormData();
    for (const img of compressedImages) {
      fd.append('files', img);
    }
    const res = await fetch('/api/v1/passengers/extract', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: fd,
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(26000)
          : undefined,
    });
    const data = (await res.json()) as {
      passengers?: ExtractedPassenger[];
      extractedTrip?: ExtractedTripMetadata;
      unverifiedCount?: number;
      needsClientOcr?: boolean;
      method?: string;
      diagnostic?: string;
      error?: string;
    };

    if (res.ok) {
      const verified = (data.passengers ?? []).filter((p) =>
        isClientVerifiedPassenger(p)
      );
      if (verified.length > 0 && !data.needsClientOcr) {
        return {
          passengers: verified,
          extractedTrip: data.extractedTrip ?? {},
          unverifiedCount:
            data.unverifiedCount ??
            Math.max(0, compressedImages.length - verified.length),
          method: data.method ?? 'gemini:batch',
          diagnostic: data.diagnostic,
        };
      }
    }
  } catch {
    // Fall through to local Tesseract per image
  }

  // Fallback: local Tesseract per image if server batch returned 0 verified rows
  const recovered: ExtractedPassenger[] = [];
  let unverified = 0;
  for (const img of compressedImages) {
    const r = await runLocalTesseractOnImage(img);
    if (r.passengers.length > 0) {
      recovered.push(...r.passengers);
    } else {
      unverified += 1;
    }
  }
  return {
    passengers: recovered,
    extractedTrip: {},
    unverifiedCount: unverified,
    method: recovered.length > 0 ? 'tesseract_batch' : 'unverified_batch',
    diagnostic:
      recovered.length === 0
        ? 'Could not verify legible passenger details from uploaded scan(s).'
        : undefined,
  };
}

/**
 * Multi-file extraction with 5-image Gemini batching, 1560px/0.80 image compression,
 * strict passport deduplication, and ZERO guessed/placeholder auto-insertion.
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
  let lastDiagnostic: string | undefined;
  let totalUnverified = 0;
  let hitCap = false;

  const total = files.length;
  let completed = 0;
  onProgress?.(total > 1 ? `0 / ${total}` : 'Extracting...', 0, total);

  const imageFiles: File[] = [];
  const otherFiles: File[] = [];
  for (const f of files) {
    if (f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name)) {
      imageFiles.push(f);
    } else {
      otherFiles.push(f);
    }
  }

  const appendVerifiedResult = (res: ClientExtractResult) => {
    if (res.method) methods.push(res.method);
    if (res.unverifiedCount) totalUnverified += res.unverifiedCount;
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

  // 1. Pre-compress & batch images (up to 5 images per Gemini 3.5 Flash-Lite call)
  const IMAGE_BATCH_SIZE = 5;
  for (let i = 0; i < imageFiles.length; i += IMAGE_BATCH_SIZE) {
    if (merged.length >= 45) {
      hitCap = true;
      break;
    }
    const rawChunk = imageFiles.slice(i, i + IMAGE_BATCH_SIZE);
    const compressedChunk = await Promise.all(
      rawChunk.map((img) => compressImageFile(img, 1560, 0.80))
    );
    const batchRes = await extractImageBatch(compressedChunk);
    appendVerifiedResult(batchRes);
    completed += rawChunk.length;
    onProgress?.(`${completed} / ${total}`, completed, total);
  }

  // 2. Process non-image files (PDFs, CSV, TXT) with bounded concurrency (2 workers)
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

  return {
    passengers: merged.slice(0, 45),
    extractedTrip: mergedTrip,
    unverifiedCount: totalUnverified,
    method: methods[0] ?? 'gemini:batch',
    diagnostic: hitCap
      ? 'Max 45 passengers per manifest reached'
      : merged.length > existingPassengers.length && totalUnverified === 0
        ? undefined
        : lastDiagnostic,
  };
}
