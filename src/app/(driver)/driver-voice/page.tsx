'use client';

import * as React from 'react';
import { Capacitor } from '@capacitor/core';
import {
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Globe,
  Loader2,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { useDriverGps } from '@/hooks/use-driver-gps';
import { PinLoginScreen } from '@/components/driver/pin-login-screen';
import { LocationRequiredGate } from '@/components/driver/location-required-gate';
import {
  DEFAULT_INSPECTION_CHECKLIST,
  type Company,
  type Driver,
  type InspectionChecklist,
  type Vehicle,
} from '@/db/schema';
import {
  KSA_CHECKPOINTS,
  KSA_CITIES,
  generateKashafManifestNumber,
  resolveCheckpointsForRoute,
} from '@/lib/compliance/ksa-corridors';
import {
  createEmptyWizardDraft,
  normalizeIsoDate,
  saveActiveWizardDraft,
  saveDraftToManifestStore,
  type KashafWizardDraft,
  type PassengerDraftRow,
} from '@/lib/driver/wizard-draft';
import {
  getOrCreateDeviceId,
  loadOfflineAuthSession,
} from '@/lib/offline/auth-session';
import { getCachedMasterData } from '@/lib/offline/offline-store';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import { extractPassengersFromFiles } from '@/lib/passengers/client-ocr';
import { generateKashafPdfBlob } from '@/lib/pdf/kashaf-pdf';
import {
  saveKashafPdfLocally,
  shareKashafPdfNative,
} from '@/lib/native/file-share-bridge';
import type { VoiceCopilotResponse } from '@/app/api/v1/voice/copilot/route';

interface FtNativeTtsBridge {
  isAvailable?: () => boolean;
  hasLanguage?: (langTag: string) => boolean;
  speak?: (text: string, langTag: string) => void;
  stop?: () => void;
}

function getNativeTtsBridge(): FtNativeTtsBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { FtNativeTts?: FtNativeTtsBridge };
  return w.FtNativeTts ?? null;
}

// Tiny valid silent WAV used to synchronously unlock HTML5 <audio> inside user gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function getAuthHeaders(includeJson = true): Record<string, string> {
  const session = loadOfflineAuthSession();
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }
  return headers;
}

export default function DriverVoicePage() {
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const { dir, locale } = useLanguage();
  const { isOnline } = useOfflineStatus();
  const gps = useDriverGps();

  const [company, setCompany] = React.useState<Company | null>(null);
  const [driverRecord, setDriverRecord] = React.useState<Driver | null>(null);
  const [vehicleRecord, setVehicleRecord] = React.useState<Vehicle | null>(null);

  const [draft, setDraft] = React.useState<KashafWizardDraft>(() => {
    const d = createEmptyWizardDraft();
    const now = new Date();
    d.manifestNumber = generateKashafManifestNumber(now);
    d.tripDate = now.toISOString().slice(0, 10);
    d.tripTime = now.toTimeString().slice(0, 5);
    return d;
  });

  // Voice recording & Co-Pilot state
  const [recording, setRecording] = React.useState(false);
  const [recordingSec, setRecordingSec] = React.useState(0);
  const [audioLevels, setAudioLevels] = React.useState<number[]>([20, 35, 25, 45, 30, 40, 22]);
  const [processingVoice, setProcessingVoice] = React.useState(false);
  const [ttsEnabled, setTtsEnabled] = React.useState(true);
  const [textCommand, setTextCommand] = React.useState('');

  const [detectedLanguage, setDetectedLanguage] = React.useState<string | null>(null);
  const [detectedLanguageCode, setDetectedLanguageCode] = React.useState<string>('en-US');
  const [isSpeaking, setIsSpeaking] = React.useState(false);
  const [lastTranscript, setLastTranscript] = React.useState<string | null>(null);
  const [assistantReply, setAssistantReply] = React.useState<string | null>(null);
  const [highlightedPaxIndices, setHighlightedPaxIndices] = React.useState<number[]>([]);

  // OCR upload state
  const [extractingDocs, setExtractingDocs] = React.useState(false);
  const [ocrStatus, setOcrStatus] = React.useState<string | null>(null);

  // Generation & Share state
  const [generatingPdf, setGeneratingPdf] = React.useState(false);
  const [generatedResult, setGeneratedResult] = React.useState<{
    manifestNumber: string;
    pdfBlob: Blob;
    uri?: string;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const analyserIntervalRef = React.useRef<number | null>(null);
  const recordingTimerRef = React.useRef<number | null>(null);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const ttsAudioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = React.useRef(false);

  const unlockHtmlAudio = React.useCallback(() => {
    if (audioUnlockedRef.current || !ttsAudioRef.current) return;
    try {
      const el = ttsAudioRef.current;
      el.src = SILENT_WAV_DATA_URI;
      el.volume = 0.01;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.pause();
          el.volume = 1.0;
          audioUnlockedRef.current = true;
        }).catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  const updateDraft = React.useCallback((patch: Partial<KashafWizardDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch, updatedAt: Date.now() };
      void saveActiveWizardDraft(next);
      return next;
    });
  }, []);

  // Load driver, vehicle, and company master data on login
  React.useEffect(() => {
    if (!isAuthenticated || !user) return;
    let cancelled = false;

    const hydrateMasterData = async () => {
      try {
        if (isOnline) {
          await runTwoWaySync();
        }
      } catch {
        // Offline cache fallback below
      }

      const [cachedCompany, cachedDrivers, cachedVehicles] = await Promise.all([
        getCachedMasterData<Company>('company'),
        getCachedMasterData<Driver[]>('drivers'),
        getCachedMasterData<Vehicle[]>('vehicles'),
      ]);

      if (cancelled) return;
      if (cachedCompany) setCompany(cachedCompany);

      const matchedDriver =
        cachedDrivers?.find((d) => d.id === user.driverId) ??
        cachedDrivers?.[0] ??
        null;
      setDriverRecord(matchedDriver);

      const matchedVehicle =
        (matchedDriver?.assignedVehicleId
          ? cachedVehicles?.find((v) => v.id === matchedDriver.assignedVehicleId)
          : null) ??
        cachedVehicles?.[0] ??
        null;
      setVehicleRecord(matchedVehicle);

      if (matchedDriver || matchedVehicle) {
        setDraft((prev) => ({
          ...prev,
          driverId: matchedDriver?.id ?? user.driverId ?? prev.driverId,
          driverNameAr: matchedDriver?.fullNameAr ?? prev.driverNameAr,
          driverNameEn: matchedDriver?.fullNameEn ?? prev.driverNameEn,
          identityType: (matchedDriver?.identityType as KashafWizardDraft['identityType']) ?? prev.identityType,
          identityNumber: matchedDriver?.identityNumber ?? prev.identityNumber,
          nationality: matchedDriver?.nationality ?? prev.nationality,
          licenseNumber: matchedDriver?.licenseNumber ?? prev.licenseNumber,
          driverCardNumber:
            matchedDriver?.driverCardNumber ??
            matchedDriver?.identityNumber ??
            prev.driverCardNumber,
          operatingCardNumber:
            matchedVehicle?.operatingCardNumber ??
            matchedDriver?.operatingCardNumber ??
            prev.operatingCardNumber,
          vehicleId: matchedVehicle?.id ?? prev.vehicleId,
          vehicleModel: matchedVehicle?.vehicleModel ?? prev.vehicleModel,
          plateNumberEn: matchedVehicle?.plateNumberEn ?? prev.plateNumberEn,
          plateNumberAr: matchedVehicle?.plateNumberAr ?? prev.plateNumberAr,
          chassisNumber: matchedVehicle?.chassisNumber ?? prev.chassisNumber,
          sequenceNumber: matchedVehicle?.sequenceNumber ?? prev.sequenceNumber,
        }));
      }
    };

    void hydrateMasterData();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user, isOnline]);

  // Start live 8s GPS + native Android foreground service once gate is GRANTED_ALWAYS
  React.useEffect(() => {
    if (!isAuthenticated || !user?.driverId || gps.gateState !== 'GRANTED_ALWAYS') {
      return;
    }

    void gps.startTracking({
      driverId: user.driverId,
      vehicleId: vehicleRecord?.id,
      intervalMs: 8000,
      isOnline,
    });

    if (Capacitor.isNativePlatform()) {
      const session = loadOfflineAuthSession();
      const plugins = (
        Capacitor as unknown as {
          Plugins?: {
            FtLocationService?: {
              startTracking?: (cfg: Record<string, string>) => Promise<void>;
            };
          };
        }
      ).Plugins;

      if (plugins?.FtLocationService?.startTracking) {
        void plugins.FtLocationService.startTracking({
          apiBaseUrl: window.location.origin,
          driverId: user.driverId,
          driverSessionId: session?.driverSessionId ?? '',
          deviceId: getOrCreateDeviceId(),
          vehicleId: vehicleRecord?.id ?? '',
          authToken: session?.accessToken ?? '',
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user?.driverId, gps.gateState, vehicleRecord?.id, isOnline]);

  // Cleanup audio streams on unmount
  React.useEffect(() => {
    return () => {
      if (analyserIntervalRef.current) window.clearInterval(analyserIntervalRef.current);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Warm up speech synthesis voices & listen to native Android TTS state events
  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleNativeTtsState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ speaking?: boolean }>).detail;
      setIsSpeaking(Boolean(detail?.speaking));
    };
    window.addEventListener('ft-tts-state', handleNativeTtsState);

    if ('speechSynthesis' in window) {
      const loadVoices = () => {
        try {
          window.speechSynthesis.getVoices();
        } catch {
          // ignore
        }
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      window.removeEventListener('ft-tts-state', handleNativeTtsState);
      try {
        getNativeTtsBridge()?.stop?.();
        if (ttsAudioRef.current) {
          ttsAudioRef.current.pause();
        }
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          window.speechSynthesis.onvoiceschanged = null;
        }
      } catch {
        // ignore
      }
    };
  }, []);

  const stopAllSpeech = React.useCallback(() => {
    setIsSpeaking(false);
    try {
      getNativeTtsBridge()?.stop?.();
    } catch {
      // ignore
    }
    try {
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      }
    } catch {
      // ignore
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }, []);

  const playServerTtsAudio = React.useCallback(
    async (text: string): Promise<boolean> => {
      const el = ttsAudioRef.current;
      if (!el) return false;
      return new Promise<boolean>((resolve) => {
        const ttsUrl = `/api/v1/voice/tts?text=${encodeURIComponent(text)}&lang=en-US&gender=male`;
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok);
        };

        el.onplay = () => setIsSpeaking(true);
        el.onended = () => {
          setIsSpeaking(false);
          finish(true);
        };
        el.onerror = () => {
          setIsSpeaking(false);
          finish(false);
        };

        try {
          el.pause();
          el.src = ttsUrl;
          el.volume = 1.0;
          const pitchEl = el as HTMLAudioElement & {
            preservesPitch?: boolean;
            mozPreservesPitch?: boolean;
            webkitPreservesPitch?: boolean;
          };
          pitchEl.preservesPitch = false;
          pitchEl.mozPreservesPitch = false;
          pitchEl.webkitPreservesPitch = false;
          el.playbackRate = 0.9;
          el.load();
          const playPromise = el.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                setIsSpeaking(true);
              })
              .catch(() => {
                setIsSpeaking(false);
                finish(false);
              });
          }
        } catch {
          setIsSpeaking(false);
          finish(false);
        }
      });
    },
    []
  );

  const speakWithBrowserSynthesis = React.useCallback(
    (text: string): boolean => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return false;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.pitch = 0.82;
        utter.rate = 0.98;
        utter.volume = 1.0;

        const voices = window.speechSynthesis.getVoices();
        if (voices.length > 0) {
          const englishVoices = voices.filter((v) =>
            v.lang.toLowerCase().startsWith('en')
          );
          const isMaleEn = (v: SpeechSynthesisVoice) => {
            const n = v.name.toLowerCase();
            return (
              (n.includes('male') && !n.includes('female')) ||
              /\b(david|mark|daniel|rishi|george|alex|guy|christopher|google uk english male)\b/.test(
                n
              )
            );
          };
          const matchedVoice =
            englishVoices.find(isMaleEn) ??
            englishVoices.find((v) =>
              v.name.toLowerCase().includes('google us english')
            ) ??
            englishVoices.find((v) => v.lang.toLowerCase() === 'en-us') ??
            englishVoices[0];
          if (matchedVoice) {
            utter.voice = matchedVoice;
          }
        }

        utter.onstart = () => setIsSpeaking(true);
        utter.onend = () => setIsSpeaking(false);
        utter.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utter);
        return true;
      } catch {
        setIsSpeaking(false);
        return false;
      }
    },
    []
  );

  /**
   * 3-Layer Resilient English-Only Male Voice Playback:
   * Layer 1: Native Android TextToSpeech bridge (English Male voice, pitch 0.82)
   * Layer 2: Server MP3 TTS proxy (/api/v1/voice/tts?lang=en-US&gender=male) via unlocked HTML5 <audio>
   * Layer 3: Native Android English fallback or Desktop browser English male speechSynthesis
   */
  const speakAssistantReply = React.useCallback(
    (text: string, _langCode?: string, forceSpeak = false) => {
      if ((!ttsEnabled && !forceSpeak) || !text.trim()) return;
      stopAllSpeech();

      const nativeBridge = getNativeTtsBridge();

      // Layer 1: Native Android English Male TTS
      if (
        nativeBridge?.isAvailable?.() &&
        nativeBridge.hasLanguage?.('en-US') &&
        nativeBridge.speak
      ) {
        nativeBridge.speak(text.trim(), 'en-US');
        return;
      }

      // Layer 2: Server English Male MP3 proxy
      void playServerTtsAudio(text.trim()).then((played) => {
        if (played) return;
        // Layer 3: Fallback to Native Android TTS or browser English male speechSynthesis
        if (nativeBridge?.isAvailable?.() && nativeBridge.speak) {
          nativeBridge.speak(text.trim(), 'en-US');
        } else {
          speakWithBrowserSynthesis(text.trim());
        }
      });
    },
    [ttsEnabled, stopAllSpeech, playServerTtsAudio, speakWithBrowserSynthesis]
  );

  const applyCopilotResponse = React.useCallback(
    (res: VoiceCopilotResponse) => {
      setDetectedLanguage(res.detectedLanguage);
      const nextLangCode = res.detectedLanguageCode || 'en-US';
      setDetectedLanguageCode(nextLangCode);
      if (res.transcript) setLastTranscript(res.transcript);
      setAssistantReply(res.assistantReply);
      speakAssistantReply(res.assistantReply, nextLangCode);

      const touchedIndices: number[] = [];

      setDraft((prev) => {
        const next: KashafWizardDraft = {
          ...prev,
          passengers: [...prev.passengers],
          inspectionChecklist: { ...prev.inspectionChecklist },
          updatedAt: Date.now(),
        };

        // 1. Apply Trip Updates
        const tu = res.tripUpdates;
        if (tu.originCity) next.originCity = tu.originCity;
        if (tu.destinationCity) next.destinationCity = tu.destinationCity;
        if (tu.customerName) {
          next.customerName = tu.customerName;
          if (!next.umrahGroupName) next.umrahGroupName = tu.customerName;
        }
        if (tu.umrahGroupName) {
          next.umrahGroupName = tu.umrahGroupName;
          if (!next.customerName) next.customerName = tu.umrahGroupName;
        }
        if (tu.tripDate) {
          const iso = normalizeIsoDate(tu.tripDate);
          if (iso) next.tripDate = iso;
        }
        if (tu.tripTime) next.tripTime = tu.tripTime;
        if (tu.notes) {
          next.notes = prev.notes ? `${prev.notes} | ${tu.notes}` : tu.notes;
        }
        if (tu.borderCrossing) {
          next.borderCrossing = tu.borderCrossing;
          next.checkpointName = tu.borderCrossing;
        } else if (tu.originCity || tu.destinationCity) {
          const autoCps = resolveCheckpointsForRoute(next.originCity, next.destinationCity);
          const primary = autoCps[0]?.nameEn ?? '';
          next.borderCrossing = primary;
          next.checkpointName = primary;
        }

        // 2. Apply Passenger Operations
        for (const op of res.passengerOperations) {
          if (op.action === 'add' && op.data?.fullName) {
            if (next.passengers.length < 45) {
              const newIdx = next.passengers.length;
              next.passengers.push({
                fullName: op.data.fullName,
                passportNo: op.data.passportNo || '-',
                nationality: op.data.nationality || '-',
                visaType: op.data.visaType || 'UMRAH',
              });
              touchedIndices.push(newIdx);
            }
          } else if (op.action === 'update' && op.data) {
            let idx = typeof op.index === 'number' ? op.index : -1;
            if (idx < 0 && op.matchName) {
              const q = op.matchName.toLowerCase();
              idx = next.passengers.findIndex((p) =>
                p.fullName.toLowerCase().includes(q)
              );
            }
            if (idx >= 0 && idx < next.passengers.length) {
              next.passengers[idx] = {
                fullName: op.data.fullName || next.passengers[idx].fullName,
                passportNo: op.data.passportNo || next.passengers[idx].passportNo,
                nationality: op.data.nationality || next.passengers[idx].nationality,
                visaType: op.data.visaType || next.passengers[idx].visaType,
              };
              touchedIndices.push(idx);
            }
          } else if (op.action === 'remove') {
            let idx = typeof op.index === 'number' ? op.index : -1;
            if (idx < 0 && op.matchName) {
              const q = op.matchName.toLowerCase();
              idx = next.passengers.findIndex((p) =>
                p.fullName.toLowerCase().includes(q)
              );
            }
            if (idx >= 0 && idx < next.passengers.length) {
              next.passengers.splice(idx, 1);
            }
          }
        }

        // 3. Apply Inspection Updates
        if (res.inspectionUpdate.markAllOk) {
          next.inspectionChecklist = { ...DEFAULT_INSPECTION_CHECKLIST };
        }
        if (res.inspectionUpdate.failedItems?.length) {
          for (const key of res.inspectionUpdate.failedItems) {
            if (key in next.inspectionChecklist) {
              next.inspectionChecklist[key as keyof InspectionChecklist] = false;
            }
          }
        }
        if (res.inspectionUpdate.inspectionNotes) {
          next.notes = next.notes
            ? `${next.notes} | Safety: ${res.inspectionUpdate.inspectionNotes}`
            : `Safety: ${res.inspectionUpdate.inspectionNotes}`;
        }

        next.mutamerCount = String(next.passengers.length);
        void saveActiveWizardDraft(next);
        return next;
      });

      setHighlightedPaxIndices(touchedIndices);
      if (touchedIndices.length > 0) {
        window.setTimeout(() => setHighlightedPaxIndices([]), 5000);
      }
    },
    [speakAssistantReply]
  );

  const sendToVoiceCopilot = React.useCallback(
    async (payload: { audioBlob?: Blob; text?: string }) => {
      setProcessingVoice(true);
      setError(null);
      try {
        const draftSnapshot = {
          originCity: draft.originCity,
          destinationCity: draft.destinationCity,
          borderCrossing: draft.checkpointName || draft.borderCrossing,
          customerName: draft.customerName,
          umrahGroupName: draft.umrahGroupName,
          tripDate: draft.tripDate,
          tripTime: draft.tripTime,
          notes: draft.notes,
          passengers: draft.passengers,
          inspectionChecklist: draft.inspectionChecklist,
        };

        let res: Response;
        if (payload.audioBlob) {
          const formData = new FormData();
          const mime = payload.audioBlob.type || 'audio/webm';
          const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
          formData.append('audio', payload.audioBlob, `voice.${ext}`);
          formData.append('draft', JSON.stringify(draftSnapshot));
          res = await fetch('/api/v1/voice/copilot', {
            method: 'POST',
            headers: getAuthHeaders(false),
            body: formData,
          });
        } else {
          res = await fetch('/api/v1/voice/copilot', {
            method: 'POST',
            headers: getAuthHeaders(true),
            body: JSON.stringify({
              textCommand: payload.text,
              draft: draftSnapshot,
            }),
          });
        }

        const data = (await res.json().catch(() => ({}))) as VoiceCopilotResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? `Voice Co-Pilot failed (HTTP ${res.status})`);
        }
        applyCopilotResponse(data);
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : 'Unable to process voice command'
        );
      } finally {
        setProcessingVoice(false);
      }
    },
    [draft, applyCopilotResponse]
  );

  const stopRecording = React.useCallback(() => {
    if (analyserIntervalRef.current) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    setRecordingSec(0);
  }, []);

  const startRecording = React.useCallback(async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        if (audioContextRef.current) {
          void audioContextRef.current.close().catch(() => {});
          audioContextRef.current = null;
        }
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        audioChunksRef.current = [];
        if (blob.size > 500) {
          void sendToVoiceCopilot({ audioBlob: blob });
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecordingSec(0);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);

      // Lightweight live audio visualizer bars
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 32;
          src.connect(analyser);
          const freq = new Uint8Array(analyser.frequencyBinCount);
          analyserIntervalRef.current = window.setInterval(() => {
            analyser.getByteFrequencyData(freq);
            const bars = [1, 2, 3, 4, 5, 6, 7].map((i) =>
              Math.max(16, Math.min(100, Math.round(((freq[i] ?? 20) / 255) * 100)))
            );
            setAudioLevels(bars);
          }, 120);
        }
      } catch {
        // Fallback animated bars
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? `Microphone access denied: ${err.message}`
          : 'Please allow microphone access to use FT Kashaf Voice.'
      );
    }
  }, [sendToVoiceCopilot]);

  const handleToggleMic = () => {
    unlockHtmlAudio();
    if (processingVoice) return;
    if (recording) {
      stopRecording();
    } else {
      stopAllSpeech();
      void startRecording();
    }
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setError(null);
    setExtractingDocs(true);
    setOcrStatus(`Scanning ${files.length} document(s)...`);

    try {
      const prevCount = draft.passengers.length;
      const res = await extractPassengersFromFiles(
        files,
        draft.passengers,
        (msg) => setOcrStatus(msg),
        (incremental) => {
          updateDraft({
            passengers: incremental,
            mutamerCount: String(incremental.length),
          });
        }
      );

      if (res.error) {
        setError(res.error);
      } else {
        const added = res.passengers.length - prevCount;
        const patch: Partial<KashafWizardDraft> = {
          passengers: res.passengers,
          mutamerCount: String(res.passengers.length),
        };
        if (res.extractedTrip.customerName && !draft.customerName) {
          patch.customerName = res.extractedTrip.customerName;
        }
        if (res.extractedTrip.originCity && !draft.originCity) {
          patch.originCity = res.extractedTrip.originCity;
        }
        if (res.extractedTrip.destinationCity && !draft.destinationCity) {
          patch.destinationCity = res.extractedTrip.destinationCity;
        }
        const nextOrigin = patch.originCity ?? draft.originCity;
        const nextDest = patch.destinationCity ?? draft.destinationCity;
        if (nextOrigin && nextDest && !draft.checkpointName) {
          const autoCp = resolveCheckpointsForRoute(nextOrigin, nextDest)[0]?.nameEn ?? '';
          if (autoCp) {
            patch.checkpointName = autoCp;
            patch.borderCrossing = autoCp;
          }
        }
        updateDraft(patch);

        if (added === 0) {
          const skipped = res.unreadableFiles?.length
            ? ` (${res.unreadableFiles.slice(0, 3).join(', ')})`
            : '';
          const msg = `Unclear scan${skipped}. Please re-upload clearly or speak the passenger details.`;
          setOcrStatus(msg);
          setAssistantReply(msg);
          speakAssistantReply(msg, detectedLanguageCode);
        } else {
          const msg = `Added ${added} verified passenger${added === 1 ? '' : 's'} from your document scan.`;
          setOcrStatus(msg);
          setAssistantReply(msg);
          speakAssistantReply(msg, detectedLanguageCode);
        }
      }
    } finally {
      setExtractingDocs(false);
    }
  };

  const handleGenerateAndShare = async (shareAfter: boolean) => {
    setError(null);
    if (!draft.originCity.trim() || !draft.destinationCity.trim()) {
      setError('Please speak or enter both Pick-up and Drop-off locations first.');
      return;
    }

    setGeneratingPdf(true);
    try {
      const effectiveManifestNum =
        draft.manifestNumber || generateKashafManifestNumber();
      const autoCps = resolveCheckpointsForRoute(
        draft.originCity,
        draft.destinationCity
      );
      const effectiveCheckpoint =
        draft.checkpointName || draft.borderCrossing || autoCps[0]?.nameEn || null;
      const effectiveCustomer =
        draft.customerName.trim() ||
        draft.umrahGroupName.trim() ||
        draft.passengers[0]?.fullName ||
        'Individual / Walk-in';

      const finalizedDraft: KashafWizardDraft = {
        ...draft,
        manifestNumber: effectiveManifestNum,
        customerName: effectiveCustomer,
        umrahGroupName: effectiveCustomer,
        checkpointName: effectiveCheckpoint ?? '',
        borderCrossing: effectiveCheckpoint ?? '',
        status: 'ISSUED',
      };

      const generated = await generateKashafPdfBlob({
        manifestNumber: effectiveManifestNum,
        status: 'ISSUED',
        issuedAt: new Date().toISOString(),
        company: company ?? {
          id: user?.companyId ?? 'company',
          nameAr: 'شركة إف تي إنترناشونال للخدمات',
          nameEn: 'FT International Services',
          crNumber: '7054629014',
          tgaLicenseNumber: '-',
        },
        driver: {
          id: finalizedDraft.driverId || user?.driverId || 'driver',
          fullNameAr: finalizedDraft.driverNameAr || driverRecord?.fullNameAr || 'سائق',
          fullNameEn: finalizedDraft.driverNameEn || driverRecord?.fullNameEn || 'Driver',
          identityType: finalizedDraft.identityType || 'IQAMA',
          identityNumber: finalizedDraft.identityNumber || driverRecord?.identityNumber || '-',
          nationality: finalizedDraft.nationality || driverRecord?.nationality || '-',
          licenseNumber: finalizedDraft.licenseNumber || driverRecord?.licenseNumber || '-',
          licenseExpiryDate: driverRecord?.licenseExpiryDate ?? '-',
          mobileNumber: driverRecord?.mobileNumber ?? '-',
          driverCardNumber: finalizedDraft.driverCardNumber || finalizedDraft.identityNumber || '-',
        },
        vehicle: {
          id: finalizedDraft.vehicleId || vehicleRecord?.id || 'vehicle',
          plateNumberAr: finalizedDraft.plateNumberAr || vehicleRecord?.plateNumberAr || '-',
          plateNumberEn: finalizedDraft.plateNumberEn || vehicleRecord?.plateNumberEn || '-',
          plateType: vehicleRecord?.plateType ?? 'PUBLIC_TRANSPORT',
          vehicleModel: finalizedDraft.vehicleModel || vehicleRecord?.vehicleModel || 'Hyundai Staria',
          operatingCardNumber:
            finalizedDraft.operatingCardNumber || vehicleRecord?.operatingCardNumber || '-',
          chassisNumber: finalizedDraft.chassisNumber || vehicleRecord?.chassisNumber || '-',
          sequenceNumber: finalizedDraft.sequenceNumber || vehicleRecord?.sequenceNumber || '-',
        },
        route: {
          originCity: finalizedDraft.originCity,
          destinationCity: finalizedDraft.destinationCity,
          borderCrossing: effectiveCheckpoint,
        },
        cargo: {
          descriptionAr: effectiveCustomer,
          descriptionEn: effectiveCustomer,
          totalWeightKg: String(finalizedDraft.passengers.length),
          sealNumber: null,
        },
        trip: {
          tripDate: finalizedDraft.tripDate,
          tripTime: finalizedDraft.tripTime,
          customerName: effectiveCustomer,
          notes: finalizedDraft.notes || null,
        },
        passengers: finalizedDraft.passengers,
        inspectionChecklist: finalizedDraft.inspectionChecklist,
        signatureDataUrl: null,
      });

      finalizedDraft.sha256Hash = generated.sha256Hash;
      updateDraft(finalizedDraft);

      // Persist locally first (offline-safe)
      await saveDraftToManifestStore(finalizedDraft);

      // Push directly to /api/v1/sync/push + archive PDF so it appears immediately in Admin Panel
      if (isOnline && finalizedDraft.driverId && finalizedDraft.vehicleId) {
        try {
          const pushItemId = Date.now();
          const idempotencyKey =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : finalizedDraft.id;

          await fetch('/api/v1/sync/push', {
            method: 'POST',
            headers: getAuthHeaders(true),
            body: JSON.stringify({
              items: [
                {
                  id: pushItemId,
                  idempotencyKey,
                  entityType: 'MANIFEST',
                  actionType: 'VOICE_CREATE',
                  timestamp: Date.now(),
                  payload: {
                    manifestId: finalizedDraft.id,
                    manifestNumber: effectiveManifestNum,
                    driverId: finalizedDraft.driverId,
                    vehicleId: finalizedDraft.vehicleId,
                    originCity: finalizedDraft.originCity,
                    destinationCity: finalizedDraft.destinationCity,
                    borderCrossing: effectiveCheckpoint,
                    checkpointName: effectiveCheckpoint,
                    tripType: finalizedDraft.tripType || 'AIRPORT_PICKUP',
                    umrahGroupName: effectiveCustomer,
                    customerName: effectiveCustomer,
                    mutamerCount: finalizedDraft.passengers.length,
                    tripDate: finalizedDraft.tripDate,
                    tripTime: finalizedDraft.tripTime,
                    operatingCardNumber: finalizedDraft.operatingCardNumber || null,
                    driverCardNumber: finalizedDraft.driverCardNumber || null,
                    notes: finalizedDraft.notes || null,
                    inspectionChecklist: finalizedDraft.inspectionChecklist,
                    passengers: finalizedDraft.passengers,
                    status: 'ISSUED',
                    sha256Hash: generated.sha256Hash,
                  },
                },
              ],
            }),
          });

          await fetch('/api/v1/manifests/archive', {
            method: 'POST',
            headers: getAuthHeaders(true),
            body: JSON.stringify({
              manifestId: finalizedDraft.id,
              manifestNumber: effectiveManifestNum,
              driverId: finalizedDraft.driverId,
              sha256Hash: generated.sha256Hash,
              pdfBase64: uint8ToBase64(generated.pdfBytes),
              signatureDataUrl: null,
            }),
          }).catch(() => {});
        } catch {
          // Offline queue already has it for automatic sync when online
        }
      }

      const saved = await saveKashafPdfLocally({
        fileName: effectiveManifestNum,
        pdfBytes: generated.pdfBytes,
      });

      setGeneratedResult({
        manifestNumber: effectiveManifestNum,
        pdfBlob: generated.pdfBlob,
        uri: saved.uri,
      });

      if (shareAfter) {
        await shareKashafPdfNative({
          title: `Kashaf ${effectiveManifestNum}`,
          fileName: effectiveManifestNum,
          uri: saved.uri,
          pdfBlob: generated.pdfBlob,
        });
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate Kashaf PDF'
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleResetTrip = () => {
    const fresh = createEmptyWizardDraft(driverRecord?.id ?? user?.driverId ?? '');
    const now = new Date();
    fresh.manifestNumber = generateKashafManifestNumber(now);
    fresh.tripDate = now.toISOString().slice(0, 10);
    fresh.tripTime = now.toTimeString().slice(0, 5);
    if (driverRecord) {
      fresh.driverNameAr = driverRecord.fullNameAr;
      fresh.driverNameEn = driverRecord.fullNameEn;
      fresh.identityNumber = driverRecord.identityNumber;
      fresh.nationality = driverRecord.nationality;
      fresh.licenseNumber = driverRecord.licenseNumber;
      fresh.driverCardNumber = driverRecord.driverCardNumber ?? driverRecord.identityNumber;
    }
    if (vehicleRecord) {
      fresh.vehicleId = vehicleRecord.id;
      fresh.vehicleModel = vehicleRecord.vehicleModel ?? 'Hyundai Staria';
      fresh.plateNumberEn = vehicleRecord.plateNumberEn;
      fresh.plateNumberAr = vehicleRecord.plateNumberAr;
      fresh.operatingCardNumber = vehicleRecord.operatingCardNumber ?? '';
      fresh.chassisNumber = vehicleRecord.chassisNumber;
      fresh.sequenceNumber = vehicleRecord.sequenceNumber;
    }
    setDraft(fresh);
    setGeneratedResult(null);
    setAssistantReply(null);
    setLastTranscript(null);
    setOcrStatus(null);
    setError(null);
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0F1B40] text-white">
        <Loader2 className="h-8 w-8 animate-spin text-[#F47C20]" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <PinLoginScreen />;
  }

  const routeCheckpoints = resolveCheckpointsForRoute(
    draft.originCity,
    draft.destinationCity
  );
  const activeCheckpoint = draft.checkpointName || draft.borderCrossing || '';
  const isCustomRoute = Boolean(
    (draft.originCity.trim() &&
      !KSA_CITIES.some(
        (c) => c.nameEn.toLowerCase() === draft.originCity.trim().toLowerCase()
      )) ||
      (draft.destinationCity.trim() &&
        !KSA_CITIES.some(
          (c) => c.nameEn.toLowerCase() === draft.destinationCity.trim().toLowerCase()
        ))
  );
  const passedSafetyCount = Object.values(draft.inspectionChecklist).filter(Boolean).length;

  return (
    <LocationRequiredGate
      driverId={user?.driverId ?? driverRecord?.id ?? ''}
      vehicleId={vehicleRecord?.id ?? null}
    >
      <div dir={dir} className="min-h-screen overflow-x-hidden bg-[#F4F6FA] pb-32 text-slate-deep">
        {/* Persistent unlocked HTML5 audio element for Layer 2 multilingual TTS */}
        <audio ref={ttsAudioRef} playsInline className="hidden" />
        <datalist id="voice-ksa-cities">
        {KSA_CITIES.map((city) => (
          <option key={city.code} value={city.nameEn}>
            {city.nameAr}
          </option>
        ))}
      </datalist>
      <datalist id="voice-ksa-checkpoints">
        {KSA_CHECKPOINTS.map((cp) => (
          <option key={cp.code} value={cp.nameEn}>
            {cp.nameAr}
          </option>
        ))}
      </datalist>

      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#111C44] px-4 py-3 text-white shadow-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 shrink-0 text-[#F47C20]" />
              <h1 className="truncate text-base font-black tracking-tight">
                FT Kashaf Voice
              </h1>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {gps.isTracking ? 'GPS LIVE' : 'GPS READY'}
              </span>
            </div>
            <p className="truncate text-[11px] font-semibold text-slate-300">
              {driverRecord?.fullNameEn ?? user?.email} •{' '}
              {vehicleRecord?.plateNumberEn ?? 'Fleet'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTtsEnabled((v) => {
                  if (v) stopAllSpeech();
                  return !v;
                });
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              title={ttsEnabled ? 'Mute Voice Replies' : 'Enable Voice Replies'}
              aria-label="Toggle voice replies"
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleResetTrip}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              title="New Kashaf Trip"
              aria-label="New trip"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/20 text-red-200 hover:bg-red-500/40"
              title="Sign Out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        {/* Hero Co-Pilot Action Panel: Mic + Document Scan Side-by-Side */}
        <section className="rounded-3xl border-2 border-[#162657]/15 bg-gradient-to-br from-[#111C44] to-[#1D3270] p-5 text-white shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-extrabold text-white">
              <Globe className="h-3.5 w-3.5 text-[#F47C20]" />
              <span>
                {detectedLanguage
                  ? `Detected: ${detectedLanguage}`
                  : 'Auto-Detects ANY Language'}
              </span>
            </span>
            <span className="text-[11px] font-bold text-slate-300" dir="ltr">
              {draft.manifestNumber}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Large Central Mic Button */}
            <button
              type="button"
              disabled={processingVoice}
              onClick={handleToggleMic}
              className={`flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-2xl border-2 px-4 py-4 font-black shadow-md transition-all active:scale-[0.98] ${
                recording
                  ? 'border-red-300 bg-red-600 text-white'
                  : processingVoice
                    ? 'border-amber-300 bg-amber-500 text-white'
                    : 'border-[#F47C20] bg-[#F47C20] text-white hover:bg-[#DF6A11]'
              }`}
            >
              {processingVoice ? (
                <>
                  <Loader2 className="h-9 w-9 animate-spin" />
                  <span className="text-sm">Understanding...</span>
                </>
              ) : recording ? (
                <>
                  <div className="flex h-9 items-end gap-1">
                    {audioLevels.map((lvl, i) => (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-white transition-all duration-100"
                        style={{ height: `${Math.max(20, lvl)}%` }}
                      />
                    ))}
                  </div>
                  <span className="flex items-center gap-1.5 text-sm">
                    <MicOff className="h-4 w-4" />
                    Tap to Stop ({recordingSec}s)
                  </span>
                </>
              ) : (
                <>
                  <Mic className="h-9 w-9" />
                  <span className="text-base">Tap to Speak</span>
                  <span className="text-[11px] font-semibold text-white/90">
                    Urdu • Arabic • Punjabi • Pashto • English • Any
                  </span>
                </>
              )}
            </button>

            {/* Side-by-Side Document / PDF Scanner */}
            <label className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-400/70 bg-emerald-600/20 px-4 py-4 text-center font-black text-white transition-colors hover:bg-emerald-600/30">
              {extractingDocs ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-emerald-300" />
                  <span className="text-xs font-bold text-emerald-100">
                    {ocrStatus || 'Scanning documents...'}
                  </span>
                </>
              ) : (
                <>
                  <Upload className="h-8 w-8 text-emerald-300" />
                  <span className="text-base">Scan Passports / PDF</span>
                  <span className="text-[11px] font-semibold text-emerald-100">
                    Upload 1–10+ photos or multi-page PDFs
                  </span>
                </>
              )}
              <input
                type="file"
                multiple
                accept="image/*,.heic,.heif,application/pdf,.csv,.txt"
                onChange={(e) => void handleDocumentUpload(e)}
                className="hidden"
              />
            </label>
          </div>

          {/* Quick Text Fallback Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockHtmlAudio();
              if (!textCommand.trim() || processingVoice) return;
              const cmd = textCommand.trim();
              setTextCommand('');
              void sendToVoiceCopilot({ text: cmd });
            }}
            className="mt-3 flex gap-2"
          >
            <input
              type="text"
              value={textCommand}
              onChange={(e) => setTextCommand(e.target.value)}
              placeholder="Or type in any language (e.g. Jeddah airport to Makkah, 3 pax...)"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white placeholder:text-slate-300 focus:border-[#F47C20] focus:bg-white/15 focus:outline-none"
            />
            <button
              type="submit"
              disabled={processingVoice || !textCommand.trim()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-black text-[#111C44] hover:bg-[#FFF3E8] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          {/* AI Assistant Reply & Transcript Banner with Auto-Speak Indicator + Replay */}
          {(assistantReply || lastTranscript || ocrStatus) && (
            <div className="mt-3 space-y-2 rounded-2xl border border-white/15 bg-white/10 p-3 text-xs">
              {lastTranscript && (
                <p className="font-semibold text-slate-300">
                  <span className="font-black text-white">You:</span> {lastTranscript}
                </p>
              )}
              {assistantReply && (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 font-extrabold text-amber-200">
                    <span className="font-black text-[#F47C20]">Co-Pilot:</span>{' '}
                    {assistantReply}
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isSpeaking && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/25 px-2 py-0.5 text-[10px] font-extrabold text-emerald-200">
                        <Volume2 className="h-3 w-3 animate-pulse" />
                        Speaking...
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        unlockHtmlAudio();
                        speakAssistantReply(assistantReply, detectedLanguageCode, true);
                      }}
                      className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/15 px-2.5 text-[10px] font-extrabold text-white hover:bg-white/25"
                    >
                      <Volume2 className="h-3 w-3" />
                      <span>Replay</span>
                    </button>
                  </div>
                </div>
              )}
              {ocrStatus && !extractingDocs && ocrStatus !== assistantReply && (
                <p className="font-bold text-emerald-200">{ocrStatus}</p>
              )}
            </div>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border-2 border-red-600 bg-red-50 p-3.5 text-xs font-extrabold text-red-700"
          >
            {error}
          </div>
        )}

        {/* Live Auto-Updating Kashaf Preview Card */}
        <section className="space-y-4 rounded-3xl border-2 border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-[#162657]">
                <FileText className="h-5 w-5 text-saudi-green" />
                <span>Live Kashaf Preview</span>
              </h2>
              {isCustomRoute && (
                <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#162657]">
                  Custom Route
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                updateDraft({
                  inspectionChecklist: { ...DEFAULT_INSPECTION_CHECKLIST },
                })
              }
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold ${
                passedSafetyCount === 16
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>Safety {passedSafetyCount}/16 OK</span>
            </button>
          </div>

          {/* Route & Auto-Resolved KSA Checkpoint */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-600">
                Pick-up (Origin)
              </label>
              <input
                type="text"
                list="voice-ksa-cities"
                value={draft.originCity}
                onChange={(e) => {
                  const nextOrigin = e.target.value;
                  const primaryCp =
                    resolveCheckpointsForRoute(nextOrigin, draft.destinationCity)[0]
                      ?.nameEn ?? '';
                  updateDraft({
                    originCity: nextOrigin,
                    checkpointName: primaryCp,
                    borderCrossing: primaryCp,
                  });
                }}
                placeholder="Any city, hotel, district, or custom pickup"
                className="mt-1 min-h-[46px] w-full rounded-xl border-2 border-slate-200 bg-[#F8FAFC] px-3 text-sm font-bold text-[#162657] focus:border-saudi-green focus:bg-white focus:outline-none"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-600">
                Drop-off (Destination)
              </label>
              <input
                type="text"
                list="voice-ksa-cities"
                value={draft.destinationCity}
                onChange={(e) => {
                  const nextDest = e.target.value;
                  const primaryCp =
                    resolveCheckpointsForRoute(draft.originCity, nextDest)[0]
                      ?.nameEn ?? '';
                  updateDraft({
                    destinationCity: nextDest,
                    checkpointName: primaryCp,
                    borderCrossing: primaryCp,
                  });
                }}
                placeholder="Any city, hotel, district, or custom drop-off"
                className="mt-1 min-h-[46px] w-full rounded-xl border-2 border-slate-200 bg-[#F8FAFC] px-3 text-sm font-bold text-[#162657] focus:border-saudi-green focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Auto-Resolved Saudi Checkpoints */}
          <div className="rounded-2xl border border-saudi-green/30 bg-saudi-green-light/30 p-3">
            <p className="flex items-center gap-1.5 text-xs font-extrabold text-saudi-green-dark">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                {routeCheckpoints.length > 0
                  ? 'Saudi Checkpoint / Miqat (Auto-Resolved)'
                  : 'Checkpoint / Miqat (Optional — Custom Route Accepted)'}
              </span>
            </p>
            {routeCheckpoints.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {routeCheckpoints.map((cp) => (
                  <button
                    key={cp.code}
                    type="button"
                    onClick={() =>
                      updateDraft({
                        checkpointName: cp.nameEn,
                        borderCrossing: cp.nameEn,
                      })
                    }
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${
                      activeCheckpoint === cp.nameEn
                        ? 'border-saudi-green bg-saudi-green text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {locale === 'ar-SA' ? cp.nameAr : cp.nameEn}
                  </button>
                ))}
              </div>
            )}
            <input
              type="text"
              list="voice-ksa-checkpoints"
              value={activeCheckpoint}
              onChange={(e) =>
                updateDraft({
                  checkpointName: e.target.value,
                  borderCrossing: e.target.value,
                })
              }
              placeholder="Auto-filled checkpoint (editable)"
              className="mt-2 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-deep"
            />
          </div>

          {/* Customer / Date / Time */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-600">
                Customer / Group
              </label>
              <input
                type="text"
                value={draft.customerName}
                onChange={(e) =>
                  updateDraft({
                    customerName: e.target.value,
                    umrahGroupName: e.target.value,
                  })
                }
                placeholder="Customer or Group name"
                className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-slate-200 bg-[#F8FAFC] px-3 text-xs font-bold text-slate-deep focus:border-saudi-green focus:bg-white focus:outline-none"
              />
              {draft.passengers.length > 0 && (
                <select
                  value={
                    draft.passengers.some((p) => p.fullName === draft.customerName)
                      ? draft.customerName
                      : ''
                  }
                  onChange={(e) => {
                    if (!e.target.value) return;
                    updateDraft({
                      customerName: e.target.value,
                      umrahGroupName: e.target.value,
                    });
                  }}
                  aria-label="Select Customer from Extracted Passengers"
                  className="mt-1.5 min-h-[38px] w-full rounded-xl border border-saudi-green/40 bg-saudi-green-light/30 px-2.5 text-[11px] font-extrabold text-[#162657] focus:border-saudi-green focus:outline-none"
                >
                  <option value="">-- Pick from extracted passengers --</option>
                  {draft.passengers.map((p, idx) => (
                    <option key={`cust-opt-${idx}-${p.passportNo}`} value={p.fullName}>
                      {idx + 1}. {p.fullName}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-600">
                Trip Date
              </label>
              <input
                type="date"
                dir="ltr"
                value={normalizeIsoDate(draft.tripDate)}
                onChange={(e) => updateDraft({ tripDate: normalizeIsoDate(e.target.value) })}
                className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-slate-200 bg-[#F8FAFC] px-3 text-xs font-bold text-slate-deep"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-extrabold text-slate-600">
                Trip Time
              </label>
              <input
                type="time"
                dir="ltr"
                value={draft.tripTime}
                onChange={(e) => updateDraft({ tripTime: e.target.value })}
                className="mt-1 min-h-[44px] w-full rounded-xl border-2 border-slate-200 bg-[#F8FAFC] px-3 text-xs font-bold text-slate-deep"
              />
            </div>
          </div>

          {/* Clickable Extracted Passenger Pills for 1-Tap Customer Selection */}
          {draft.passengers.length > 0 && (
            <div className="rounded-2xl border border-[#162657]/15 bg-[#F8FAFC] p-3">
              <p className="text-[11px] font-extrabold text-[#162657]">
                Select Customer from Extracted Passengers:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {draft.passengers.map((p, idx) => {
                  const isCustomer = draft.customerName === p.fullName;
                  return (
                    <button
                      key={`cust-pill-${idx}-${p.passportNo}`}
                      type="button"
                      onClick={() =>
                        updateDraft({
                          customerName: p.fullName,
                          umrahGroupName: p.fullName,
                        })
                      }
                      className={`min-h-[32px] rounded-full border px-3 py-1 text-[11px] font-extrabold transition-colors ${
                        isCustomer
                          ? 'border-saudi-green bg-saudi-green text-white shadow-xs'
                          : 'border-slate-300 bg-white text-[#162657] hover:border-saudi-green'
                      }`}
                    >
                      {idx + 1}. {p.fullName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Passenger List with Voice-Edit Highlights */}
          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#162657]">
                <Users className="h-4 w-4 text-[#F47C20]" />
                <span>Passengers ({draft.passengers.length})</span>
              </p>
              <span className="text-[11px] font-semibold text-slate-500">
                Scan documents or speak to add / fix
              </span>
            </div>

            {draft.passengers.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] px-4 py-4 text-center text-xs font-semibold text-slate-500">
                No passengers yet — scan passports/PDFs or tap the Mic to add passengers.
              </p>
            ) : (
              <div className="max-h-[280px] space-y-2 overflow-y-auto pr-1">
                {draft.passengers.map((p: PassengerDraftRow, idx: number) => {
                  const isHighlighted = highlightedPaxIndices.includes(idx);
                  return (
                    <div
                      key={`${idx}-${p.passportNo}`}
                      className={`flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 transition-colors ${
                        isHighlighted
                          ? 'border-emerald-500 bg-emerald-50'
                          : 'border-slate-200 bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-extrabold text-[#162657]">
                          {idx + 1}. {p.fullName}
                        </p>
                        <p className="truncate text-[11px] font-semibold text-slate-600">
                          <span dir="ltr">{p.passportNo}</span> • {p.nationality} •{' '}
                          <span className="font-extrabold text-saudi-green-dark">
                            {p.visaType}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft({
                            passengers: draft.passengers.filter((_, i) => i !== idx),
                            mutamerCount: String(Math.max(0, draft.passengers.length - 1)),
                          })
                        }
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                        aria-label="Remove passenger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Generate & Share Actions */}
          <div className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={generatingPdf}
              onClick={() => void handleGenerateAndShare(true)}
              className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-saudi-green px-5 text-sm font-black text-white shadow-md hover:bg-saudi-green-dark disabled:opacity-60"
            >
              {generatingPdf ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Share2 className="h-5 w-5" />
              )}
              <span>
                {generatingPdf
                  ? 'Generating Kashaf...'
                  : 'Generate Kashaf & Share WhatsApp'}
              </span>
            </button>

            <button
              type="button"
              disabled={generatingPdf}
              onClick={() => void handleGenerateAndShare(false)}
              className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#162657] bg-white px-5 text-sm font-black text-[#162657] hover:bg-[#EEF2FF] disabled:opacity-60"
            >
              <MapPin className="h-5 w-5 text-[#F47C20]" />
              <span>Save Kashaf PDF Only</span>
            </button>
          </div>

          {generatedResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-3.5 text-xs font-extrabold text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <span>
                  Kashaf {generatedResult.manifestNumber} saved & synced to Admin Panel!
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  void shareKashafPdfNative({
                    title: `Kashaf ${generatedResult.manifestNumber}`,
                    fileName: generatedResult.manifestNumber,
                    uri: generatedResult.uri,
                    pdfBlob: generatedResult.pdfBlob,
                  })
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-black text-white hover:bg-emerald-700"
              >
                <Share2 className="h-4 w-4" />
                <span>Share Again</span>
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Permanently Pinned Floating Voice Assistant Dock with Rich Multi-State Animations */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-2xl border-2 border-[#162657]/25 bg-[#111C44]/95 px-3 py-2.5 text-white shadow-2xl backdrop-blur-md">
          {/* Animated Multi-State Mic Button */}
          <div className="relative shrink-0">
            {/* Idle: Soft ambient breathing glow */}
            {!recording && !processingVoice && !isSpeaking && (
              <span className="pointer-events-none absolute -inset-1 rounded-2xl bg-[#F47C20]/30 blur-xs animate-pulse" />
            )}

            {/* Listening: Dual expanding sonar ripple rings */}
            {recording && (
              <>
                <span className="pointer-events-none absolute -inset-2 rounded-2xl border-2 border-red-400/70 animate-ping" />
                <span className="pointer-events-none absolute -inset-1 rounded-2xl bg-red-500/35 animate-pulse" />
              </>
            )}

            {/* Processing: Rotating luminous ring */}
            {processingVoice && (
              <span className="pointer-events-none absolute -inset-1 rounded-2xl border-2 border-dashed border-amber-300 animate-spin" />
            )}

            {/* Speaking: Emerald rhythmic aura */}
            {isSpeaking && !recording && !processingVoice && (
              <span className="pointer-events-none absolute -inset-1 rounded-2xl bg-emerald-400/30 blur-xs animate-pulse" />
            )}

            <button
              type="button"
              disabled={processingVoice}
              onClick={handleToggleMic}
              className={`relative flex min-h-[52px] items-center gap-2 rounded-xl px-4 text-xs font-black shadow-lg transition-all active:scale-95 ${
                recording
                  ? 'bg-red-600 text-white'
                  : processingVoice
                    ? 'bg-amber-500 text-white'
                    : isSpeaking
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#F47C20] text-white hover:bg-[#DF6A11]'
              }`}
              aria-label={recording ? 'Stop voice recording' : 'Tap to speak'}
            >
              {processingVoice ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span>Thinking...</span>
                </>
              ) : recording ? (
                <>
                  <MicOff className="h-5 w-5 animate-pulse" />
                  <span>Stop ({recordingSec}s)</span>
                </>
              ) : isSpeaking ? (
                <>
                  <div className="flex h-4 items-end gap-0.5">
                    <span className="h-2.5 w-1 rounded-full bg-white animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="h-4 w-1 rounded-full bg-white animate-bounce" style={{ animationDelay: '120ms' }} />
                    <span className="h-3 w-1 rounded-full bg-white animate-bounce" style={{ animationDelay: '240ms' }} />
                    <span className="h-4 w-1 rounded-full bg-white animate-bounce" style={{ animationDelay: '360ms' }} />
                  </div>
                  <span>Speaking</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" />
                  <span>Speak</span>
                </>
              )}
            </button>
          </div>

          <div className="min-w-0 flex-1">
            {recording ? (
              <div className="flex items-center gap-2">
                <div className="flex h-5 items-end gap-0.5">
                  {audioLevels.map((lvl, i) => (
                    <span
                      key={i}
                      className="w-1 rounded-full bg-[#F47C20] transition-all duration-100"
                      style={{ height: `${Math.max(25, lvl)}%` }}
                    />
                  ))}
                </div>
                <span className="truncate text-xs font-extrabold text-amber-200">
                  Listening in any language...
                </span>
              </div>
            ) : isSpeaking ? (
              <div className="flex items-center gap-2">
                <div className="flex h-4 items-end gap-0.5">
                  <span className="h-2 w-1 rounded-full bg-emerald-300 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="h-4 w-1 rounded-full bg-emerald-300 animate-bounce" style={{ animationDelay: '100ms' }} />
                  <span className="h-3 w-1 rounded-full bg-emerald-300 animate-bounce" style={{ animationDelay: '200ms' }} />
                  <span className="h-4 w-1 rounded-full bg-emerald-300 animate-bounce" style={{ animationDelay: '300ms' }} />
                  <span className="h-2.5 w-1 rounded-full bg-emerald-300 animate-bounce" style={{ animationDelay: '400ms' }} />
                </div>
                <span className="truncate text-xs font-extrabold text-emerald-300">
                  Speaking (English Male)...
                </span>
              </div>
            ) : (
              <p className="truncate text-xs font-bold text-slate-200">
                {assistantReply
                  ? assistantReply
                  : detectedLanguage
                    ? `Input: ${detectedLanguage} • English Male Reply`
                    : 'Voice Co-Pilot pinned — speak any language'}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {assistantReply && (
              <button
                type="button"
                onClick={() => {
                  unlockHtmlAudio();
                  speakAssistantReply(assistantReply, 'en-US', true);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25"
                title="Replay voice reply"
                aria-label="Replay voice reply"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTtsEnabled((v) => {
                  if (v) stopAllSpeech();
                  return !v;
                });
              }}
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                ttsEnabled
                  ? 'bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/35'
                  : 'bg-white/10 text-slate-400 hover:bg-white/20'
              }`}
              title={ttsEnabled ? 'Mute voice replies' : 'Unmute voice replies'}
              aria-label="Toggle voice mute"
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
      </div>
    </LocationRequiredGate>
  );
}
