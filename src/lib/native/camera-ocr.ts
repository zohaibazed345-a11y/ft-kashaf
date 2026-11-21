import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { toWesternDigits } from '@/lib/compliance/ksa-validators';

export interface CapturedDocumentPhoto {
  dataUrl: string;
  capturedAt: number;
}

export async function captureDocumentPhotoNative(): Promise<CapturedDocumentPhoto | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 80,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Prompt,
    allowEditing: false,
  });

  if (!photo.dataUrl) return null;
  return {
    dataUrl: photo.dataUrl,
    capturedAt: Date.now(),
  };
}

export interface ExtractedSaudiCandidates {
  nationalIds: string[];
  iqamas: string[];
  borderNumbers: string[];
  plateLettersEn: string[];
}

export function extractSaudiIdCandidatesFromText(
  rawText: string
): ExtractedSaudiCandidates {
  const normalized = toWesternDigits(rawText).toUpperCase();

  const nationalIds = Array.from(
    new Set(normalized.match(/\b1\d{9}\b/g) ?? [])
  );
  const iqamas = Array.from(new Set(normalized.match(/\b2\d{9}\b/g) ?? []));
  const borderNumbers = Array.from(
    new Set(normalized.match(/\b[34]\d{9}\b/g) ?? [])
  );
  const plateLettersEn = Array.from(
    new Set(normalized.match(/\b[ABJDRSXTEGKLZNHUV]{3}\b/g) ?? [])
  );

  return {
    nationalIds,
    iqamas,
    borderNumbers,
    plateLettersEn,
  };
}
