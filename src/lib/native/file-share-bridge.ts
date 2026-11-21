import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const NATIVE_KASHAF_DIR = 'FT_Kashaf_Manifests';

export interface SavePdfResult {
  saved: boolean;
  locationType: 'NATIVE_DOCUMENTS' | 'WEB_DOWNLOAD';
  filePath: string;
  uri?: string;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function triggerWebBlobDownload(blob: Blob, fileName: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveKashafPdfLocally(params: {
  fileName: string;
  pdfBytes: Uint8Array;
}): Promise<SavePdfResult> {
  const safeName = params.fileName.replace(/[^A-Za-z0-9-_]/g, '');
  const fullName = safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.mkdir({
        path: NATIVE_KASHAF_DIR,
        directory: Directory.Documents,
        recursive: true,
      });
    } catch {
      // Directory may already exist
    }

    const filePath = `${NATIVE_KASHAF_DIR}/${fullName}`;
    const result = await Filesystem.writeFile({
      path: filePath,
      data: uint8ArrayToBase64(params.pdfBytes),
      directory: Directory.Documents,
      recursive: true,
    });

    return {
      saved: true,
      locationType: 'NATIVE_DOCUMENTS',
      filePath,
      uri: result.uri,
    };
  }

  const blob = new Blob([new Uint8Array(params.pdfBytes)], {
    type: 'application/pdf',
  });
  triggerWebBlobDownload(blob, fullName);

  return {
    saved: true,
    locationType: 'WEB_DOWNLOAD',
    filePath: fullName,
  };
}

export async function shareKashafPdfNative(params: {
  title: string;
  fileName: string;
  uri?: string;
  pdfBlob: Blob;
}): Promise<{ shared: boolean }> {
  if (Capacitor.isNativePlatform() && params.uri) {
    await Share.share({
      title: params.title,
      text: `FT International Services — ${params.title}`,
      url: params.uri,
      dialogTitle: params.title,
    });
    return { shared: true };
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const file = new File(
      [params.pdfBlob],
      params.fileName.endsWith('.pdf')
        ? params.fileName
        : `${params.fileName}.pdf`,
      { type: 'application/pdf' }
    );

    if (
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: params.title,
        files: [file],
      });
      return { shared: true };
    }
  }

  triggerWebBlobDownload(params.pdfBlob, params.fileName);
  return { shared: true };
}
