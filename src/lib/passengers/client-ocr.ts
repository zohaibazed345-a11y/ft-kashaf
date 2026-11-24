'use client';

import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import type {
  ExtractedPassenger,
  ExtractedTripMetadata,
} from '@/lib/passengers/extractor';

function clientNeedsFieldOcr(p: ExtractedPassenger): boolean {
  const nameWeak =
    !p.fullName ||
    p.fullName.trim().length < 3 ||
    /^passenger\s*\d*$/i.test(p.fullName.trim());
  const passClean = (p.passportNo || '').replace(/[\s\-<]/g, '');
  const passInvalid = !passClean || passClean === '-' || passClean.length < 5 || !/\d/.test(passClean);
  const natMissing = !p.nationality || p.nationality.trim() === '' || p.nationality === '-';
  const visaMissing = !p.visaType || p.visaType.trim() === '' || p.visaType === '-';
  return nameWeak || passInvalid || natMissing || visaMissing;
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
  transcript?: string;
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
 * Downscales large camera photos on canvas (maxWidth px, JPEG quality) for fast upload & OCR.
 */
async function compressImageFile(
  file: File,
  maxWidth = 1600,
  quality = 0.82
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

/**
 * Renders up to 2 pages of a scanned PDF to compressed JPEG File(s) (max 1280px, quality 0.75)
 * so they can be sent directly to fast Groq Vision instead of slow browser Tesseract OCR.
 */
async function renderPdfPagesToJpegFiles(
  file: File,
  onProgress?: (status: string) => void
): Promise<File[]> {
  try {
    onProgress?.('Preparing scanned PDF for Groq Vision...');
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await Promise.race([
      pdfjsLib.getDocument({ data: arrayBuffer }).promise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('PDF render timeout')), 10000)
      ),
    ]);
    const maxPages = Math.min(pdf.numPages, 2);
    const jpegFiles: File[] = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const scale = Math.min(2.0, 1600 / Math.max(baseViewport.width, baseViewport.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      try {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.82)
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

  return {
    passengers: data.passengers ?? [],
    extractedTrip: data.extractedTrip ?? {},
    method: data.method ?? 'client_tesseract_ocr',
  };
}

export async function extractPassengersFromText(
  text: string
): Promise<ClientExtractResult> {
  return parseOcrTextViaApi(text);
}

/**
 * Extracts passengers and trip metadata from Images/Screenshots, PDFs, or CSV/TXT files.
 */
export async function extractPassengersFromFile(
  file: File,
  onProgress?: (status: string) => void
): Promise<ClientExtractResult> {
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  try {
    let uploadFile = file;
    if (isImage) {
      onProgress?.('Compressing & uploading...');
      uploadFile = await compressImageFile(file, 2000, 0.88);
    }

    onProgress?.('Extracting with Groq AI...');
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
      method?: string;
      transcript?: string;
      needsClientOcr?: boolean;
      diagnostic?: string;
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

    const serverPassengers = data.passengers ?? [];
    const hasMissingFields =
      isImage &&
      serverPassengers.length > 0 &&
      serverPassengers.some((p) => clientNeedsFieldOcr(p));

    if (serverPassengers.length > 0 && !hasMissingFields) {
      return {
        passengers: serverPassengers,
        extractedTrip: data.extractedTrip ?? {},
        method: data.method ?? 'groq',
        diagnostic: data.diagnostic,
      };
    }

    // 2. Fallback / Enrichment: client-side Tesseract OCR reusing the already-compressed image
    if (isImage) {
      onProgress?.('Running on-device OCR...');
      try {
        const worker = await getReusableTesseractWorker();
        const result = await worker.recognize(uploadFile);
        const ocrText = result.data.text ?? '';
        if (ocrText.trim().length > 0) {
          onProgress?.('Parsing passenger list...');
          const ocrRes = await parseOcrTextViaApi(ocrText);
          if (serverPassengers.length > 0) {
            const enriched = mergeClientVerifiedPassengers(serverPassengers, ocrRes.passengers);
            return {
              passengers: enriched,
              extractedTrip: data.extractedTrip ?? ocrRes.extractedTrip ?? {},
              method: `${data.method ?? 'groq'}+ocr_enrich`,
            };
          }
          if (ocrRes.passengers.length > 0) return ocrRes;
          return {
            ...ocrRes,
            diagnostic:
              data.diagnostic ??
              `OCR read ${ocrText.trim().length} chars but found 0 valid passenger rows.`,
          };
        }
      } catch {
        cachedTesseractWorker = null;
      }
      if (serverPassengers.length > 0) {
        return {
          passengers: serverPassengers,
          extractedTrip: data.extractedTrip ?? {},
          method: data.method ?? 'groq',
        };
      }
    }

    // 3. Scanned PDF: render pages to 1600px JPEG and extract with bounded concurrency (2 pages at a time)
    if (isPdf && (data.needsClientOcr || (data.passengers ?? []).length === 0)) {
      const pageJpegs = await renderPdfPagesToJpegFiles(file, onProgress);
      if (pageJpegs.length > 0) {
        onProgress?.('Extracting scanned PDF with Groq AI...');
        const pageResults: Array<{
          passengers?: ExtractedPassenger[];
          extractedTrip?: ExtractedTripMetadata;
        }> = new Array(pageJpegs.length);
        let pageCursor = 0;
        const PAGE_CONCURRENCY = Math.min(2, pageJpegs.length);
        await Promise.all(
          Array.from({ length: PAGE_CONCURRENCY }, async () => {
            while (pageCursor < pageJpegs.length) {
              const idx = pageCursor;
              pageCursor += 1;
              const img = pageJpegs[idx];
              if (!img) continue;
              const fd = new FormData();
              fd.append('file', img);
              pageResults[idx] = await fetch('/api/v1/passengers/extract', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: fd,
                signal:
                  typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
                    ? AbortSignal.timeout(22000)
                    : undefined,
              })
                .then((r) => r.json())
                .catch(() => ({ passengers: [] }));
            }
          })
        );
        const combinedPassengers: ExtractedPassenger[] = [];
        const seenPdfPassports = new Set<string>();
        const combinedTrip: ExtractedTripMetadata = {};
        for (let pIdx = 0; pIdx < pageResults.length; pIdx++) {
          const pr = pageResults[pIdx];
          let pagePax = Array.isArray(pr?.passengers) ? pr.passengers : [];
          if (
            (pagePax.length === 0 || pagePax.some((p) => clientNeedsFieldOcr(p))) &&
            pageJpegs[pIdx]
          ) {
            try {
              const worker = await getReusableTesseractWorker();
              const ocrResult = await worker.recognize(pageJpegs[pIdx]);
              const ocrText = ocrResult.data.text ?? '';
              if (ocrText.trim().length > 0) {
                const ocrRes = await parseOcrTextViaApi(ocrText);
                if (ocrRes.passengers.length > 0) {
                  pagePax =
                    pagePax.length > 0
                      ? mergeClientVerifiedPassengers(pagePax, ocrRes.passengers)
                      : ocrRes.passengers;
                }
              }
            } catch {
              cachedTesseractWorker = null;
            }
          }
          for (const pax of pagePax) {
            const key = (pax.passportNo || '').trim().toUpperCase();
            if (key && key !== '-' && key.length >= 4) {
              if (seenPdfPassports.has(key)) continue;
              seenPdfPassports.add(key);
            }
            combinedPassengers.push(pax);
          }
          if (pr?.extractedTrip) {
            Object.assign(combinedTrip, pr.extractedTrip);
          }
        }
        if (combinedPassengers.length > 0) {
          return {
            passengers: combinedPassengers.slice(0, 45),
            extractedTrip: combinedTrip,
            method: 'groq:scanned_pdf_vision',
          };
        }
      }
    }

    return {
      passengers: data.passengers ?? [],
      extractedTrip: data.extractedTrip ?? {},
      method: data.method ?? 'pdf_text_parser',
      diagnostic: data.diagnostic,
    };
  } catch (err: unknown) {
    return {
      passengers: [],
      extractedTrip: {},
      method: 'error',
      error: err instanceof Error ? err.message : 'Extraction failed',
    };
  }
}

function buildFallbackPassengerFromFile(file: File, index: number): ExtractedPassenger {
  const rawBase = (file.name || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const isGenericCameraName =
    !rawBase ||
    /^(img|dsc|pxl|vid|whatsapp|photo|image|screenshot|scan|doc|file|pdf|page)[\s0-9]*$/i.test(
      rawBase
    ) ||
    /^[0-9\s]+$/.test(rawBase);

  return {
    fullName: isGenericCameraName ? `Passenger ${index + 1}` : rawBase.slice(0, 60),
    passportNo: '-',
    nationality: '-',
    visaType: '-',
  };
}

/**
 * Processes multiple uploaded files using a bounded-concurrency worker pool (4 concurrent),
 * deduplicates ONLY exact real passport numbers (never dropping passengers with missing passportNo),
 * guarantees every uploaded document produces at least 1 passenger row (zero document rejection),
 * and streams progressive UI updates as each file finishes.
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
      .filter((p) => p && p !== '-' && p.length >= 4)
  );
  const mergedTrip: ExtractedTripMetadata = {};
  const methods: string[] = [];
  let lastDiagnostic: string | undefined;
  let realExtractedCount = 0;
  let hitCap = false;

  const CONCURRENCY = Math.min(4, Math.max(1, files.length));
  let nextIndex = 0;
  let completed = 0;
  const total = files.length;

  onProgress?.(
    total > 1 ? `0 / ${total}` : 'Extracting...',
    0,
    total
  );

  const worker = async () => {
    while (nextIndex < total) {
      if (merged.length >= 45) {
        hitCap = true;
        break;
      }
      const idx = nextIndex;
      nextIndex += 1;
      const file = files[idx];
      if (!file) continue;

      try {
        const res = await extractPassengersFromFile(file);
        if (res.method) methods.push(res.method);
        const fileDiag = res.diagnostic ?? res.error;
        if (fileDiag) {
          lastDiagnostic = `${file.name}: ${fileDiag}`;
          if (res.passengers.length === 0) {
            console.warn(`[passenger-extract] ${file.name}:`, fileDiag);
          }
        }

        if (res.passengers.length > 0) {
          realExtractedCount += res.passengers.length;
        }
        const filePassengers =
          res.passengers.length > 0
            ? res.passengers
            : [buildFallbackPassengerFromFile(file, idx)];

        let addedAny = false;
        for (const p of filePassengers) {
          if (merged.length >= 45) {
            hitCap = true;
            break;
          }
          const key = p.passportNo.trim().toUpperCase();
          if (key && key !== '-' && key.length >= 4) {
            if (seenPassports.has(key)) continue;
            seenPassports.add(key);
          }
          merged.push(p);
          addedAny = true;
        }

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

        if (addedAny && onIncrementalPassengers) {
          onIncrementalPassengers([...merged.slice(0, 45)]);
        }
      } catch {
        // Zero document rejection: still add a fallback row so the driver never loses an uploaded file
        if (merged.length < 45) {
          merged.push(buildFallbackPassengerFromFile(file, idx));
          if (onIncrementalPassengers) {
            onIncrementalPassengers([...merged.slice(0, 45)]);
          }
        } else {
          hitCap = true;
        }
      } finally {
        completed += 1;
        onProgress?.(`${completed} / ${total}`, completed, total);
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  return {
    passengers: merged.slice(0, 45),
    extractedTrip: mergedTrip,
    method: methods[0] ?? 'multi_file_pool',
    diagnostic: hitCap
      ? 'Max 45 passengers per manifest reached'
      : realExtractedCount > 0
        ? undefined
        : lastDiagnostic,
  };
}
