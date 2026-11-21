'use client';

import * as React from 'react';
import { Camera as CameraIcon, CheckCircle2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useLanguage } from '@/components/providers/language-provider';
import { Button } from '@/components/ui/button';
import {
  captureDocumentPhotoNative,
  extractSaudiIdCandidatesFromText,
  type ExtractedSaudiCandidates,
} from '@/lib/native/camera-ocr';

export interface DocumentScanCardProps {
  onPhotoCaptured?: (dataUrl: string) => void;
  onCandidatesDetected?: (candidates: ExtractedSaudiCandidates) => void;
}

export function DocumentScanCard({
  onPhotoCaptured,
  onCandidatesDetected,
}: DocumentScanCardProps) {
  const { isRtl } = useLanguage();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [ocrText, setOcrText] = React.useState('');

  const handleCaptureClick = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await captureDocumentPhotoNative();
        if (photo) {
          setPreviewUrl(photo.dataUrl);
          onPhotoCaptured?.(photo.dataUrl);
        }
      } catch {
        // User cancelled camera prompt
      }
      return;
    }

    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewUrl(reader.result);
        onPhotoCaptured?.(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExtractText = (value: string) => {
    setOcrText(value);
    if (value.trim()) {
      onCandidatesDetected?.(extractSaudiIdCandidatesFromText(value));
    }
  };

  return (
    <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-surface-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-extrabold text-slate-deep">
            {isRtl
              ? 'تصوير الهوية / الإقامة / الاستمارة (اختياري)'
              : 'Capture ID / Iqama / Istimara Photo (Optional)'}
          </p>
          <p className="text-xs font-semibold text-slate-600">
            {isRtl
              ? 'التقط صورة للمستند أو الصق النص لاستخراج الأرقام تلقائياً'
              : 'Snap a reference photo or paste recognized text to auto-detect IDs'}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void handleCaptureClick()}
        >
          <CameraIcon className="h-5 w-5 text-saudi-green" />
          <span>{isRtl ? 'التقاط صورة' : 'Capture Photo'}</span>
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {previewUrl && (
        <div className="mt-3 flex items-center gap-2 text-xs font-bold text-saudi-green-dark">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            {isRtl ? 'تم إرفاق صورة المستند بنجاح' : 'Document photo attached'}
          </span>
        </div>
      )}

      <input
        type="text"
        value={ocrText}
        onChange={(e) => handleExtractText(e.target.value)}
        placeholder={
          isRtl
            ? 'الصق نص المسح لاستخراج رقم الهوية أو الإقامة...'
            : 'Paste scanned text to extract Iqama / National ID...'
        }
        className="mt-3 min-h-[48px] w-full rounded-xl border border-slate-300 bg-surface-pure px-3 text-sm font-medium text-slate-deep focus:border-saudi-green focus:outline-none"
      />
    </div>
  );
}
