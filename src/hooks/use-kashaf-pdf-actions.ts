'use client';

import * as React from 'react';
import {
  generateKashafPdfBlob,
  type KashafPdfInput,
  type KashafPdfResult,
} from '@/lib/pdf/kashaf-pdf';
import {
  saveKashafPdfLocally,
  shareKashafPdfNative,
  type SavePdfResult,
} from '@/lib/native/file-share-bridge';
import { loadOfflineAuthSession } from '@/lib/offline/auth-session';

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export interface ArchiveContext {
  manifestId: string;
  driverId: string;
}

export interface UseKashafPdfActionsReturn {
  isGenerating: boolean;
  isSaving: boolean;
  isSharing: boolean;
  isArchiving: boolean;
  lastSavedPath: string | null;
  lastArchiveUrl: string | null;
  error: string | null;
  generateAndSaveLocal: (
    input: KashafPdfInput
  ) => Promise<{ pdf: KashafPdfResult; save: SavePdfResult } | null>;
  generateAndShare: (input: KashafPdfInput) => Promise<boolean>;
  archiveToCloud: (
    input: KashafPdfInput,
    context: ArchiveContext
  ) => Promise<{ pdfBlobUrl: string; signatureBlobUrl: string | null } | null>;
}

export function useKashafPdfActions(): UseKashafPdfActionsReturn {
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isSharing, setIsSharing] = React.useState(false);
  const [isArchiving, setIsArchiving] = React.useState(false);
  const [lastSavedPath, setLastSavedPath] = React.useState<string | null>(null);
  const [lastArchiveUrl, setLastArchiveUrl] = React.useState<string | null>(
    null
  );
  const [error, setError] = React.useState<string | null>(null);

  const generateAndSaveLocal = React.useCallback(
    async (input: KashafPdfInput) => {
      setError(null);
      setIsGenerating(true);
      try {
        const pdf = await generateKashafPdfBlob(input);
        setIsGenerating(false);
        setIsSaving(true);

        const save = await saveKashafPdfLocally({
          fileName: input.manifestNumber,
          pdfBytes: pdf.pdfBytes,
        });
        setLastSavedPath(save.filePath);
        return { pdf, save };
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : 'Failed to save Kashaf PDF'
        );
        return null;
      } finally {
        setIsGenerating(false);
        setIsSaving(false);
      }
    },
    []
  );

  const generateAndShare = React.useCallback(async (input: KashafPdfInput) => {
    setError(null);
    setIsGenerating(true);
    try {
      const pdf = await generateKashafPdfBlob(input);
      setIsGenerating(false);
      setIsSharing(true);

      const saved = await saveKashafPdfLocally({
        fileName: input.manifestNumber,
        pdfBytes: pdf.pdfBytes,
      });
      setLastSavedPath(saved.filePath);

      await shareKashafPdfNative({
        title: `Kashaf ${input.manifestNumber}`,
        fileName: input.manifestNumber,
        uri: saved.uri,
        pdfBlob: pdf.pdfBlob,
      });
      return true;
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to share Kashaf PDF'
      );
      return false;
    } finally {
      setIsGenerating(false);
      setIsSharing(false);
    }
  }, []);

  const archiveToCloud = React.useCallback(
    async (input: KashafPdfInput, context: ArchiveContext) => {
      setError(null);
      setIsGenerating(true);
      try {
        const pdf = await generateKashafPdfBlob(input);
        setIsGenerating(false);
        setIsArchiving(true);

        const session = loadOfflineAuthSession();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (session?.accessToken) {
          headers.Authorization = `Bearer ${session.accessToken}`;
        }

        const res = await fetch('/api/v1/manifests/archive', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            manifestId: context.manifestId,
            manifestNumber: input.manifestNumber,
            driverId: context.driverId,
            sha256Hash: pdf.sha256Hash,
            pdfBase64: uint8ArrayToBase64(pdf.pdfBytes),
            signatureDataUrl: input.signatureDataUrl ?? null,
          }),
        });

        const data = (await res.json()) as {
          error?: string;
          pdfBlobUrl?: string;
          signatureBlobUrl?: string | null;
        };

        if (!res.ok || !data.pdfBlobUrl) {
          throw new Error(data.error ?? `Archive failed (HTTP ${res.status})`);
        }

        setLastArchiveUrl(data.pdfBlobUrl);
        return {
          pdfBlobUrl: data.pdfBlobUrl,
          signatureBlobUrl: data.signatureBlobUrl ?? null,
        };
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : 'Failed to archive Kashaf PDF'
        );
        return null;
      } finally {
        setIsGenerating(false);
        setIsArchiving(false);
      }
    },
    []
  );

  return {
    isGenerating,
    isSaving,
    isSharing,
    isArchiving,
    lastSavedPath,
    lastArchiveUrl,
    error,
    generateAndSaveLocal,
    generateAndShare,
    archiveToCloud,
  };
}
