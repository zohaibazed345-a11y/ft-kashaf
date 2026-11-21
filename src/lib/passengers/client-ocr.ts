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
 * Extracts passengers and trip metadata from Images/Screenshots (via client-side
 * Tesseract.js OCR — zero API keys required) or PDF/CSV/TXT files (via /api/v1/passengers/extract).
 */
export async function extractPassengersFromFile(
  file: File,
  onProgress?: (status: string) => void
): Promise<ClientExtractResult> {
  const isImage = file.type.startsWith('image/');

  try {
    if (isImage) {
      onProgress?.('Running on-device OCR...');
      let ocrText = '';
      try {
        const Tesseract = await import('tesseract.js');
        const result = await Tesseract.recognize(file, 'eng');
        ocrText = result.data.text ?? '';
      } catch {
        // Fallback: send raw image to server endpoint if Tesseract is blocked
      }

      const formData = new FormData();
      if (ocrText.trim().length > 0) {
        formData.append('ocrText', ocrText);
      } else {
        formData.append('file', file);
      }

      onProgress?.('Parsing passenger list...');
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

    // PDF, CSV, or TXT — send directly to /api/v1/passengers/extract
    onProgress?.('Extracting from document...');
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
      method: data.method ?? 'pdf_text_parser',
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
