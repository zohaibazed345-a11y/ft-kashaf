'use client';

import { loadOfflineAuthSession } from '@/lib/offline/auth-session';
import type {
  ExtractedPassenger,
  ExtractedTripMetadata,
} from '@/lib/passengers/extractor';

export interface ClientExtractResult {
  passengers: ExtractedPassenger[];
  extractedTrip: ExtractedTripMetadata;
  method: string;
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
 * Renders up to 3 pages of a scanned PDF to canvas using pdfjs-dist and runs Tesseract OCR.
 */
async function runScannedPdfOcr(
  file: File,
  onProgress?: (status: string) => void
): Promise<string> {
  try {
    onProgress?.('Rendering scanned PDF pages...');
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const maxPages = Math.min(pdf.numPages, 3);
    const Tesseract = await import('tesseract.js');
    const texts: string[] = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      onProgress?.(`Running OCR on PDF page ${pageNum}/${maxPages}...`);
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const result = await Tesseract.recognize(canvas, 'eng');
      if (result.data.text) {
        texts.push(result.data.text);
      }
    }

    return texts.join('\n');
  } catch {
    return '';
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

/**
 * Extracts passengers and trip metadata from Images/Screenshots (via client-side
 * Tesseract.js OCR) or PDF/CSV/TXT files (with automatic scanned-PDF canvas OCR fallback).
 */
export async function extractPassengersFromFile(
  file: File,
  onProgress?: (status: string) => void
): Promise<ClientExtractResult> {
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  try {
    // 1. Try server-side extraction first (uses Gemini Multimodal when GEMINI_API_KEY is set,
    //    or deterministic PDF/CSV/TXT parser)
    onProgress?.('Extracting passengers...');
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/v1/passengers/extract', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData,
    });

    const data = (await res.json()) as {
      passengers?: ExtractedPassenger[];
      extractedTrip?: ExtractedTripMetadata;
      method?: string;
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

    if ((data.passengers ?? []).length > 0) {
      return {
        passengers: data.passengers ?? [],
        extractedTrip: data.extractedTrip ?? {},
        method: data.method ?? 'gemini_vision',
      };
    }

    // 2. Fallback: client-side Tesseract OCR for images when no AI key is configured
    if (isImage) {
      onProgress?.('Running on-device OCR...');
      try {
        const Tesseract = await import('tesseract.js');
        const result = await Tesseract.recognize(file, 'eng');
        const ocrText = result.data.text ?? '';
        if (ocrText.trim().length > 0) {
          onProgress?.('Parsing passenger list...');
          const ocrRes = await parseOcrTextViaApi(ocrText);
          if (ocrRes.passengers.length > 0) return ocrRes;
          return {
            ...ocrRes,
            diagnostic:
              data.diagnostic ??
              `OCR read ${ocrText.trim().length} chars but found 0 valid passenger rows.`,
          };
        }
      } catch {
        // Ignore OCR error
      }
    }

    // 3. Fallback: scanned PDF canvas OCR when server PDF text extraction returned 0 passengers
    if (isPdf && (data.needsClientOcr || (data.passengers ?? []).length === 0)) {
      const pdfOcrText = await runScannedPdfOcr(file, onProgress);
      if (pdfOcrText.trim().length > 0) {
        onProgress?.('Parsing scanned PDF...');
        const ocrRes = await parseOcrTextViaApi(pdfOcrText);
        if (ocrRes.passengers.length > 0) return ocrRes;
        return {
          ...ocrRes,
          diagnostic:
            data.diagnostic ??
            `Scanned PDF OCR read ${pdfOcrText.trim().length} chars but found 0 valid passenger rows.`,
        };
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

/**
 * Processes multiple uploaded files (e.g., 4 family visa PDFs or passport photos)
 * sequentially, deduplicates by passport number (up to 45 max), and merges trip metadata.
 */
export async function extractPassengersFromFiles(
  files: File[],
  existingPassengers: ExtractedPassenger[] = [],
  onProgress?: (status: string) => void
): Promise<ClientExtractResult> {
  const merged: ExtractedPassenger[] = [...existingPassengers];
  const seenPassports = new Set<string>(
    existingPassengers
      .map((p) => p.passportNo.trim().toUpperCase())
      .filter((p) => p && p !== '-')
  );
  const mergedTrip: ExtractedTripMetadata = {};
  const methods: string[] = [];
  let lastDiagnostic: string | undefined;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(`Extracting file ${i + 1} of ${files.length}...`);
    const res = await extractPassengersFromFile(file, (stepMsg) => {
      onProgress?.(`File ${i + 1}/${files.length}: ${stepMsg}`);
    });

    if (res.method) methods.push(res.method);
    if (res.diagnostic) lastDiagnostic = res.diagnostic;

    for (const p of res.passengers) {
      const key = p.passportNo.trim().toUpperCase();
      if (key && key !== '-' && seenPassports.has(key)) {
        continue;
      }
      if (key && key !== '-') seenPassports.add(key);
      merged.push(p);
      if (merged.length >= 45) break;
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

    if (merged.length >= 45) break;
  }

  return {
    passengers: merged.slice(0, 45),
    extractedTrip: mergedTrip,
    method: methods[0] ?? 'multi_file',
    diagnostic: lastDiagnostic,
  };
}
