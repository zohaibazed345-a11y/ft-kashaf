'use client';

import * as React from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowUpDown,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  Globe,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { useOfflineStatus } from '@/hooks/use-offline-status';
import { useDriverGps } from '@/hooks/use-driver-gps';
import { useKashafPdfActions } from '@/hooks/use-kashaf-pdf-actions';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { FtPreloader } from '@/components/common/ft-preloader';
import { PinLoginScreen } from '@/components/driver/pin-login-screen';
import { LocationRequiredGate } from '@/components/driver/location-required-gate';
import { PassengersDrawer } from '@/components/driver/passengers-drawer';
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
  UMRAH_STANDARD_CORRIDORS,
  generateKashafManifestNumber,
  resolveCheckpointsForRoute,
} from '@/lib/compliance/ksa-corridors';
import {
  createEmptyWizardDraft,
  normalizeIsoDate,
  saveActiveWizardDraft,
  type KashafWizardDraft,
} from '@/lib/driver/wizard-draft';
import {
  getOrCreateDeviceId,
  loadOfflineAuthSession,
} from '@/lib/offline/auth-session';
import {
  getCachedMasterData,
  saveOfflineManifest,
} from '@/lib/offline/offline-store';
import { runTwoWaySync } from '@/lib/offline/sync-engine';
import { captureSingleManifestPoint } from '@/lib/telemetry/gps-tracker';
import { buildDriverKashafPdfInput } from '@/lib/pdf/build-driver-kashaf-input';
import type { KashafPdfInput } from '@/lib/pdf/kashaf-pdf';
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

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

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
  const {
    user,
    driverProfile,
    companyProfile,
    isAuthenticated,
    isLoading,
  } = useAuth();
  const { dir, locale, isRtl, t } = useLanguage();
  const { isOnline } = useOfflineStatus();
  const gps = useDriverGps();
  const {
    isGenerating,
    isSaving,
    isSharing,
    error: pdfError,
    generateAndSaveLocal,
    generateAndShare,
    archiveToCloud,
  } = useKashafPdfActions();

  const [mounted, setMounted] = React.useState(false);
  const [company, setCompany] = React.useState<Company | null>(null);
  const [driverRecord, setDriverRecord] = React.useState<Driver | null>(null);
  const [availableVehicles, setAvailableVehicles] = React.useState<Vehicle[]>([]);
  const [assignedVehicle, setAssignedVehicle] = React.useState<Vehicle | null>(null);
  const [customerIndex, setCustomerIndex] = React.useState<number>(-1);

  const [draft, setDraft] = React.useState<KashafWizardDraft>(() => {
    const d = createEmptyWizardDraft();
    const now = new Date();
    d.manifestNumber = generateKashafManifestNumber(now);
    d.tripDate = now.toISOString().slice(0, 10);
    d.tripTime = now.toTimeString().slice(0, 5);
    return d;
  });

  // Voice recording & English-only male Co-Pilot state
  const [recording, setRecording] = React.useState(false);
  const [recordingSec, setRecordingSec] = React.useState(0);
  const [audioLevels, setAudioLevels] = React.useState<number[]>([20, 35, 25, 45, 30, 40, 22]);
  const [processingVoice, setProcessingVoice] = React.useState(false);
  const [ttsEnabled, setTtsEnabled] = React.useState(true);
  const [isSpeaking, setIsSpeaking] = React.useState(false);
  const [textCommand, setTextCommand] = React.useState('');

  const [detectedLanguage, setDetectedLanguage] = React.useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = React.useState<string | null>(null);
  const [assistantReply, setAssistantReply] = React.useState<string | null>(null);

  // Manifest submission state
  const [submitting, setSubmitting] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [issuedHash, setIssuedHash] = React.useState<string | null>(null);
  const [lastPdfInput, setLastPdfInput] = React.useState<KashafPdfInput | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<Blob[]>([]);
  const analyserIntervalRef = React.useRef<number | null>(null);
  const recordingTimerRef = React.useRef<number | null>(null);
  const audioContextRef = React.useRef<AudioContext | null>(null);
  const ttsAudioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = React.useRef(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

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

  const selectVehicle = React.useCallback(
    (vehicleId: string) => {
      const found = availableVehicles.find((v) => v.id === vehicleId) ?? null;
      setAssignedVehicle(found);
      if (found) {
        updateDraft({
          vehicleId: found.id,
          vehicleModel: found.vehicleModel ?? 'Hyundai Staria',
          plateNumberEn: found.plateNumberEn,
          plateNumberAr: found.plateNumberAr,
          operatingCardNumber: found.operatingCardNumber ?? '',
          chassisNumber: found.chassisNumber,
          sequenceNumber: found.sequenceNumber,
        });
      }
    },
    [availableVehicles, updateDraft]
  );

  // Hydrate driver, vehicles, and company master data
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

      const vehiclesList = cachedVehicles ?? [];
      setAvailableVehicles(vehiclesList);

      const matchedVehicle =
        (matchedDriver?.assignedVehicleId
          ? vehiclesList.find((v) => v.id === matchedDriver.assignedVehicleId)
          : null) ??
        vehiclesList[0] ??
        null;
      setAssignedVehicle(matchedVehicle);

      if (matchedDriver || matchedVehicle || driverProfile) {
        setDraft((prev) => ({
          ...prev,
          driverId: matchedDriver?.id ?? driverProfile?.id ?? user.driverId ?? prev.driverId,
          driverNameAr:
            matchedDriver?.fullNameAr ?? driverProfile?.fullNameAr ?? prev.driverNameAr,
          driverNameEn:
            matchedDriver?.fullNameEn ?? driverProfile?.fullNameEn ?? prev.driverNameEn,
          identityType:
            ((matchedDriver?.identityType ?? driverProfile?.identityType) as KashafWizardDraft['identityType']) ??
            prev.identityType,
          identityNumber:
            matchedDriver?.identityNumber ?? driverProfile?.identityNumber ?? prev.identityNumber,
          nationality:
            matchedDriver?.nationality ?? driverProfile?.nationality ?? prev.nationality,
          licenseNumber:
            matchedDriver?.licenseNumber ?? driverProfile?.licenseNumber ?? prev.licenseNumber,
          driverCardNumber:
            matchedDriver?.driverCardNumber ??
            driverProfile?.driverCardNumber ??
            matchedDriver?.identityNumber ??
            driverProfile?.identityNumber ??
            prev.driverCardNumber,
          operatingCardNumber:
            matchedVehicle?.operatingCardNumber ??
            matchedDriver?.operatingCardNumber ??
            driverProfile?.operatingCardNumber ??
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
  }, [isAuthenticated, user, driverProfile, isOnline]);

  // Start 8s live GPS + native Android foreground service
  React.useEffect(() => {
    if (!isAuthenticated || !user?.driverId || gps.gateState !== 'GRANTED_ALWAYS') {
      return;
    }

    void gps.startTracking({
      driverId: user.driverId,
      vehicleId: assignedVehicle?.id,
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
          vehicleId: assignedVehicle?.id ?? '',
          authToken: session?.accessToken ?? '',
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user?.driverId, gps.gateState, assignedVehicle?.id, isOnline]);

  // Cleanup audio streams on unmount
  React.useEffect(() => {
    return () => {
      if (analyserIntervalRef.current) window.clearInterval(analyserIntervalRef.current);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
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
        if (ttsAudioRef.current) ttsAudioRef.current.pause();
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
              .then(() => setIsSpeaking(true))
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

  const speakWithBrowserSynthesis = React.useCallback((text: string): boolean => {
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
            /\b(david|mark|daniel|rishi|george|alex|guy|christopher|google uk english male)\b/.test(n)
          );
        };
        const matchedVoice =
          englishVoices.find(isMaleEn) ??
          englishVoices.find((v) => v.name.toLowerCase().includes('google us english')) ??
          englishVoices.find((v) => v.lang.toLowerCase() === 'en-us') ??
          englishVoices[0];
        if (matchedVoice) utter.voice = matchedVoice;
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
  }, []);

  const speakAssistantReply = React.useCallback(
    (text: string, forceSpeak = false) => {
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
        // Layer 3: Fallback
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
      if (res.transcript) setLastTranscript(res.transcript);
      setAssistantReply(res.assistantReply);
      speakAssistantReply(res.assistantReply);

      setDraft((prev) => {
        const next: KashafWizardDraft = {
          ...prev,
          passengers: [...prev.passengers],
          inspectionChecklist: { ...prev.inspectionChecklist },
          updatedAt: Date.now(),
        };

        const tu = res.tripUpdates;
        if (tu.originCity) next.originCity = tu.originCity;
        if (tu.destinationCity) next.destinationCity = tu.destinationCity;
        if (tu.customerName) {
          next.customerName = tu.customerName;
          next.umrahGroupName = tu.customerName;
        }
        if (tu.umrahGroupName && !tu.customerName) {
          next.umrahGroupName = tu.umrahGroupName;
          next.customerName = tu.umrahGroupName;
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

        for (const op of res.passengerOperations) {
          if (op.action === 'add' && op.data?.fullName) {
            if (next.passengers.length < 45) {
              next.passengers.push({
                fullName: op.data.fullName,
                passportNo: op.data.passportNo || '-',
                nationality: op.data.nationality || '-',
                visaType: op.data.visaType || 'UMRAH',
              });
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
    },
    [speakAssistantReply]
  );

  const sendToVoiceCopilot = React.useCallback(
    async (payload: { audioBlob?: Blob; text?: string }) => {
      setProcessingVoice(true);
      setFormError(null);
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
        setFormError(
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
    setFormError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setFormError('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const preferredMime =
        typeof MediaRecorder !== 'undefined' &&
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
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
        stream.getTracks().forEach((tr) => tr.stop());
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
        // Fallback bars
      }
    } catch (err: unknown) {
      setFormError(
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

  const effectiveCustomerName = React.useMemo(() => {
    const selected =
      customerIndex >= 0 && customerIndex < draft.passengers.length
        ? draft.passengers[customerIndex]
        : null;
    return (
      draft.customerName.trim() ||
      selected?.fullName?.trim() ||
      draft.umrahGroupName.trim() ||
      draft.passengers[0]?.fullName?.trim() ||
      'Umrah Group'
    );
  }, [customerIndex, draft.passengers, draft.customerName, draft.umrahGroupName]);

  const handleGenerateAndSend = async () => {
    setFormError(null);
    if (!draft.originCity.trim() || !draft.destinationCity.trim()) {
      setFormError(
        isRtl
          ? 'براہ کرم روانگی اور منزل کا مقام درج کریں'
          : 'Please speak or enter both Pick-up and Drop-off locations'
      );
      return;
    }

    setSubmitting(true);
    setStatusMessage(null);

    try {
      const effectiveManifestNum =
        draft.manifestNumber || generateKashafManifestNumber();
      const autoCps = resolveCheckpointsForRoute(
        draft.originCity,
        draft.destinationCity
      );
      const effectiveCheckpoint =
        draft.checkpointName || draft.borderCrossing || autoCps[0]?.nameEn || null;

      let capturedGps = draft.gpsStamp;
      const effectiveDriverId =
        draft.driverId || driverProfile?.id || user?.driverId || user?.userId || '';
      if (!capturedGps && effectiveDriverId) {
        try {
          const sample = await captureSingleManifestPoint({
            driverId: effectiveDriverId,
            vehicleId: draft.vehicleId || assignedVehicle?.id || undefined,
            manifestId: draft.id,
          });
          capturedGps = {
            latitude: sample.latitude,
            longitude: sample.longitude,
            recordedAt: sample.recordedAt,
          };
        } catch {
          // Proceed even without GPS lock
        }
      }

      const finalizedDraft: KashafWizardDraft = {
        ...draft,
        manifestNumber: effectiveManifestNum,
        customerName: effectiveCustomerName,
        umrahGroupName: effectiveCustomerName,
        checkpointName: effectiveCheckpoint ?? '',
        borderCrossing: effectiveCheckpoint ?? '',
        gpsStamp: capturedGps ?? null,
        status: 'ISSUED',
      };

      const pdfInput = buildDriverKashafPdfInput({
        draft: finalizedDraft,
        company: companyProfile ?? company,
        driverProfile: driverRecord ?? driverProfile,
        vehicle: assignedVehicle,
        user,
        fallbackCompanyNameAr: t('brand.company'),
        customerNameOverride: effectiveCustomerName,
        gpsOverride: capturedGps ?? null,
        signatureDataUrlOverride: null,
        baseUrl: typeof window !== 'undefined' ? window.location.origin : undefined,
      });

      const result = await generateAndSaveLocal(pdfInput);
      if (result) {
        const now = Date.now();
        setIssuedHash(result.pdf.sha256Hash);
        setLastPdfInput(pdfInput);
        updateDraft({
          ...finalizedDraft,
          status: 'ISSUED',
          sha256Hash: result.pdf.sha256Hash,
        });

        await saveOfflineManifest(
          {
            id: finalizedDraft.id,
            manifestNumber: effectiveManifestNum,
            driverId: effectiveDriverId,
            vehicleId: finalizedDraft.vehicleId || assignedVehicle?.id || '',
            status: 'ISSUED',
            syncStatus: 'PENDING_SYNC',
            payload: {
              manifestId: finalizedDraft.id,
              manifestNumber: effectiveManifestNum,
              driverId: effectiveDriverId,
              vehicleId: finalizedDraft.vehicleId || assignedVehicle?.id || '',
              originCity: finalizedDraft.originCity,
              destinationCity: finalizedDraft.destinationCity,
              borderCrossing: effectiveCheckpoint,
              checkpointName: effectiveCheckpoint,
              tripType: finalizedDraft.tripType || 'AIRPORT_PICKUP',
              tripDate: finalizedDraft.tripDate,
              tripTime: finalizedDraft.tripTime,
              customerName: effectiveCustomerName,
              umrahGroupName: effectiveCustomerName,
              mutamerCount:
                finalizedDraft.passengers.length || Number(finalizedDraft.mutamerCount) || 0,
              operatingCardNumber:
                finalizedDraft.operatingCardNumber ||
                assignedVehicle?.operatingCardNumber ||
                null,
              driverCardNumber:
                finalizedDraft.driverCardNumber ||
                driverProfile?.driverCardNumber ||
                null,
              notes: finalizedDraft.notes?.trim() || null,
              manifestRequest: 'REQUESTED',
              manifestStatus: 'ISSUED',
              inspectionChecklist:
                finalizedDraft.inspectionChecklist ?? DEFAULT_INSPECTION_CHECKLIST,
              passengers: finalizedDraft.passengers,
              status: 'ISSUED',
              sha256Hash: result.pdf.sha256Hash,
            },
            sha256Hash: result.pdf.sha256Hash,
            updatedAt: now,
            createdAt: now,
          },
          'MANIFEST_SIGN'
        );

        if (isOnline && effectiveDriverId) {
          void archiveToCloud(pdfInput, {
            manifestId: finalizedDraft.id,
            driverId: effectiveDriverId,
          }).catch(() => {});
          void runTwoWaySync().catch(() => {});
        }

        const doneMsg =
          isRtl
            ? 'عمرہ کَشَف کامیابی سے جاری، محفوظ اور کلاؤڈ سے مطابقت پذیر ہو رہا ہے!'
            : 'Umrah Manifest issued, saved offline, and syncing to cloud!';
        setStatusMessage(doneMsg);
        speakAssistantReply('Your Kashaf manifest is ready and saved.');
      }
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to generate Kashaf PDF'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewTrip = () => {
    const fresh = createEmptyWizardDraft(
      driverRecord?.id ?? driverProfile?.id ?? user?.driverId ?? ''
    );
    const now = new Date();
    fresh.manifestNumber = generateKashafManifestNumber(now);
    fresh.tripDate = now.toISOString().slice(0, 10);
    fresh.tripTime = now.toTimeString().slice(0, 5);
    setDraft({
      ...fresh,
      driverNameEn: driverRecord?.fullNameEn ?? driverProfile?.fullNameEn ?? '',
      driverNameAr: driverRecord?.fullNameAr ?? driverProfile?.fullNameAr ?? '',
      identityNumber: driverRecord?.identityNumber ?? driverProfile?.identityNumber ?? '',
      nationality: driverRecord?.nationality ?? driverProfile?.nationality ?? 'Pakistan',
      licenseNumber: driverRecord?.licenseNumber ?? driverProfile?.licenseNumber ?? '',
      driverCardNumber:
        driverRecord?.driverCardNumber ??
        driverProfile?.driverCardNumber ??
        driverRecord?.identityNumber ??
        '',
      operatingCardNumber:
        assignedVehicle?.operatingCardNumber ??
        driverRecord?.operatingCardNumber ??
        '',
      vehicleId: assignedVehicle?.id ?? '',
      vehicleModel: assignedVehicle?.vehicleModel ?? 'Hyundai Staria',
      plateNumberEn: assignedVehicle?.plateNumberEn ?? '',
      plateNumberAr: assignedVehicle?.plateNumberAr ?? '',
      chassisNumber: assignedVehicle?.chassisNumber ?? '',
      sequenceNumber: assignedVehicle?.sequenceNumber ?? '',
    });
    setCustomerIndex(-1);
    setIssuedHash(null);
    setLastPdfInput(null);
    setStatusMessage(null);
    setFormError(null);
    setAssistantReply(null);
    setLastTranscript(null);
  };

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
    <div dir={dir} className="ft-safe-area min-h-screen overflow-x-hidden bg-[#F5F7FB] text-[#162657]">
      {/* Persistent unlocked HTML5 audio element for English Male TTS */}
      <audio ref={ttsAudioRef} playsInline className="hidden" />

      {/* Standard Clutter-Free Driver Top Bar (Matches /driver) */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-surface-pure/95 px-4 py-2.5 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icons/icon-192.png"
              alt="FT"
              className="h-9 w-9 rounded-xl shadow-sm"
            />
            <div className="flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
                title={isOnline ? 'Online' : 'Offline'}
              />
              <span className="text-sm font-black text-slate-deep">FT Kashaf Voice</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      {!mounted || isLoading ? (
        <FtPreloader label={isRtl ? 'لوڈ ہو رہا ہے...' : 'Loading FT Kashaf Voice...'} />
      ) : !isAuthenticated ? (
        <PinLoginScreen />
      ) : (
        <LocationRequiredGate
          driverId={driverRecord?.id ?? driverProfile?.id ?? user?.driverId ?? ''}
          vehicleId={assignedVehicle?.id ?? null}
        >
          <main className="ft-fade-up mx-auto max-w-2xl space-y-4 px-4 py-5 pb-36">
            <datalist id="voice-ksa-hubs">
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

            {/* Top Auto-Filled Driver & Vehicle Banner + Switch Vehicle Selector (Matches /driver) */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#162657] text-white shadow-sm">
                    <Bus className="h-6 w-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h1 className="truncate text-base font-black text-[#162657]">
                      {isRtl
                        ? draft.driverNameAr || draft.driverNameEn || user?.email
                        : draft.driverNameEn || user?.email}
                    </h1>
                    <p className="truncate text-xs font-extrabold text-[#F47C20]" dir="ltr">
                      {draft.plateNumberEn || '-'} • {draft.vehicleModel || '-'}
                    </p>
                  </div>
                </div>

                {availableVehicles.length > 1 && (
                  <div className="w-full sm:w-auto">
                    <label className="block text-[11px] font-extrabold text-slate-500">
                      {locale === 'ar-SA'
                        ? 'تغيير المركبة'
                        : locale === 'ur-PK'
                          ? 'گاڑی بدلیں'
                          : 'Switch Vehicle'}
                    </label>
                    <select
                      value={assignedVehicle?.id ?? ''}
                      onChange={(e) => selectVehicle(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-xs font-extrabold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                    >
                      {availableVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plateNumberEn} — {v.vehicleModel || v.vehicleType}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </section>

            {/* Compact Voice Co-Pilot Card (Matches Standard Card Styling) */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#F47C20]" />
                  <span className="text-sm font-black text-[#162657]">
                    Voice Co-Pilot
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2F7] px-2.5 py-0.5 text-[11px] font-extrabold text-[#162657]">
                    <Globe className="h-3 w-3 text-[#F47C20]" />
                    {detectedLanguage ? `${detectedLanguage} → EN` : 'Any Language → EN Male'}
                  </span>
                </div>
                <span className="text-[11px] font-bold text-slate-400" dir="ltr">
                  {draft.manifestNumber}
                </span>
              </div>

              {(assistantReply || lastTranscript) && (
                <div className="mt-3 space-y-1.5 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3 text-xs">
                  {lastTranscript && (
                    <p className="font-semibold text-slate-600">
                      <span className="font-black text-[#162657]">You:</span> {lastTranscript}
                    </p>
                  )}
                  {assistantReply && (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 font-extrabold text-[#006C35]">
                        <span className="font-black text-[#F47C20]">Assistant:</span>{' '}
                        {assistantReply}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          unlockHtmlAudio();
                          speakAssistantReply(assistantReply, true);
                        }}
                        className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-extrabold text-[#162657] hover:border-[#F47C20]"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-[#F47C20]" />
                        <span>{isSpeaking ? 'Speaking...' : 'Replay'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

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
                  placeholder="Tap pinned Speak below or type in any language..."
                  className="min-h-[44px] min-w-0 flex-1 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-xs font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={processingVoice || !textCommand.trim()}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-2xl bg-[#162657] px-3.5 text-white hover:bg-[#111C44] disabled:opacity-50"
                  aria-label="Send command"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </section>

            {/* Section 1 · Trip Details (Exact Standard /driver Layout) */}
            <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
              <div className="mb-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-black text-[#162657]">
                    {locale === 'ar-SA'
                      ? '1 · تفاصيل الرحلة'
                      : locale === 'ur-PK'
                        ? '1 · سفر کی تفصیلات'
                        : '1 · Trip details'}
                  </h2>
                  {isCustomRoute && (
                    <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#162657]">
                      Custom Route
                    </span>
                  )}
                </div>
                <span className="text-xs font-bold text-slate-400">
                  {locale === 'ar-SA'
                    ? 'مسار بلمسة واحدة'
                    : locale === 'ur-PK'
                      ? '1-ٹیپ روٹ'
                      : '1-tap route'}
                </span>
              </div>

              {/* 12 Preset Routes Selector + Scrollable Pills */}
              <div className="mb-3">
                <select
                  value={
                    UMRAH_STANDARD_CORRIDORS.find(
                      (c) =>
                        c.originCity === draft.originCity &&
                        c.destinationCity === draft.destinationCity
                    )?.id ?? ''
                  }
                  onChange={(e) => {
                    const chosen = UMRAH_STANDARD_CORRIDORS.find(
                      (c) => c.id === e.target.value
                    );
                    if (chosen) {
                      updateDraft({
                        originCity: chosen.originCity,
                        destinationCity: chosen.destinationCity,
                        checkpointName: chosen.borderCrossing ?? '',
                        borderCrossing: chosen.borderCrossing ?? '',
                        tripType:
                          (chosen.tripType as KashafWizardDraft['tripType']) ??
                          'AIRPORT_PICKUP',
                      });
                    }
                  }}
                  className="min-h-[50px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3.5 text-xs font-extrabold text-[#162657] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                >
                  <option value="">
                    {locale === 'ar-SA'
                      ? '-- اختر المسار الجاهز (١٢ مساراً) --'
                      : locale === 'ur-PK'
                        ? '-- تیار روٹ منتخب کریں (12 روٹس) --'
                        : '-- Select Preset Route (12 Routes) --'}
                  </option>
                  {UMRAH_STANDARD_CORRIDORS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.originCity} to {c.destinationCity}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
                {UMRAH_STANDARD_CORRIDORS.map((r) => {
                  const active =
                    draft.originCity === r.originCity &&
                    draft.destinationCity === r.destinationCity;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() =>
                        updateDraft({
                          originCity: r.originCity,
                          destinationCity: r.destinationCity,
                          checkpointName: r.borderCrossing ?? '',
                          borderCrossing: r.borderCrossing ?? '',
                          tripType:
                            (r.tripType as KashafWizardDraft['tripType']) ??
                            'AIRPORT_PICKUP',
                        })
                      }
                      className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-extrabold transition-colors ${
                        active
                          ? 'bg-[#111C44] text-white shadow-sm'
                          : 'border border-slate-200 bg-white text-[#111C44] hover:bg-[#EEF2F7]'
                      }`}
                    >
                      {r.originCity} → {r.destinationCity}
                    </button>
                  );
                })}
              </div>

              {/* Stacked Pick-up & Drop-off with Swap Pill (Accepts ANY Custom Place) */}
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-[#162657]">
                    {locale === 'ar-SA'
                      ? 'نقطة الانطلاق'
                      : locale === 'ur-PK'
                        ? 'روانگی کا مقام'
                        : 'Pick-up location'}
                  </label>
                  <input
                    type="text"
                    list="voice-ksa-hubs"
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
                    placeholder="Jeddah Airport (KAIA) or any custom location"
                    className="min-h-[54px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-4 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="block text-xs font-extrabold text-[#162657]">
                      {locale === 'ar-SA'
                        ? 'نقطة الوصول'
                        : locale === 'ur-PK'
                          ? 'منزل کا مقام'
                          : 'Drop-off location'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const nextOrigin = draft.destinationCity;
                        const nextDest = draft.originCity;
                        const resolved = resolveCheckpointsForRoute(nextOrigin, nextDest);
                        const primaryCp = resolved[0]?.nameEn ?? '';
                        updateDraft({
                          originCity: nextOrigin,
                          destinationCity: nextDest,
                          checkpointName: primaryCp,
                          borderCrossing: primaryCp,
                        });
                      }}
                      className="ft-press inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-extrabold text-[#162657] shadow-sm hover:border-[#F47C20] hover:text-[#F47C20]"
                      aria-label="Swap Origin and Destination"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" />
                      <span>
                        {locale === 'ar-SA' ? 'تبديل' : locale === 'ur-PK' ? 'تبدیل' : 'Swap'}
                      </span>
                    </button>
                  </div>
                  <input
                    type="text"
                    list="voice-ksa-hubs"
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
                    placeholder="Makkah Hotels or any custom location"
                    className="min-h-[54px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-4 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Auto-Detected Saudi Checkpoints & Editable Override */}
                <div className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-[#162657]">
                      {routeCheckpoints.length > 0
                        ? locale === 'ar-SA'
                          ? 'نقطة التفتيش / الميقات (تلقائي)'
                          : locale === 'ur-PK'
                            ? 'چیک پوائنٹ / میقات (خودکار)'
                            : 'Saudi Checkpoint / Miqat (Auto)'
                        : 'Checkpoint / Miqat (Optional — Custom Route)'}
                    </label>
                    {routeCheckpoints.length > 0 && (
                      <span className="rounded-full bg-[#E6F4EC] px-2 py-0.5 text-[10px] font-extrabold text-[#006C35]">
                        {routeCheckpoints.length} detected
                      </span>
                    )}
                  </div>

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
                          className={`min-h-[32px] rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                            activeCheckpoint === cp.nameEn
                              ? 'border-[#006C35] bg-[#006C35] text-white'
                              : 'border-slate-200 bg-white text-[#162657] hover:border-[#006C35]'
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
                    placeholder="Auto-filled checkpoint (or type custom)"
                    className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:outline-none"
                  />
                </div>
              </div>

              {/* Journey Date + Journey Time & Now Badge */}
              <div className="mt-4 grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1.5 block text-xs font-extrabold text-[#162657]">
                    {locale === 'ar-SA'
                      ? 'تاريخ الرحلة'
                      : locale === 'ur-PK'
                        ? 'سفر کی تاریخ'
                        : 'Journey date'}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={normalizeIsoDate(draft.tripDate)}
                    onChange={(e) =>
                      updateDraft({ tripDate: normalizeIsoDate(e.target.value) })
                    }
                    className="min-h-[52px] w-full min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-sm font-extrabold text-[#111C44] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <label className="truncate text-xs font-extrabold text-[#162657]">
                      {locale === 'ar-SA'
                        ? 'وقت الرحلة'
                        : locale === 'ur-PK'
                          ? 'سفر کا وقت'
                          : 'Journey time'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        updateDraft({
                          tripDate: now.toISOString().slice(0, 10),
                          tripTime: now.toTimeString().slice(0, 5),
                        });
                      }}
                      className="shrink-0 rounded-lg bg-[#FFEBD6] px-2.5 py-0.5 text-xs font-bold text-[#D9650F] transition-colors hover:bg-[#F47C20] hover:text-white"
                    >
                      {locale === 'ar-SA' ? 'الآن' : locale === 'ur-PK' ? 'ابھی' : 'Now'}
                    </button>
                  </div>
                  <input
                    type="time"
                    dir="ltr"
                    value={draft.tripTime}
                    onChange={(e) => updateDraft({ tripTime: e.target.value })}
                    className="min-h-[52px] w-full min-w-0 rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-3 text-sm font-extrabold text-[#111C44] focus:border-[#F47C20] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Customer / Group Name + 1-Tap Extracted Passenger Selector */}
              <div className="mt-4 space-y-2 border-t border-slate-200/80 pt-4">
                <label className="block text-xs font-extrabold text-[#162657]">
                  {locale === 'ar-SA'
                    ? 'اسم العميل / المجموعة'
                    : locale === 'ur-PK'
                      ? 'کسٹمر / گروپ کا نام'
                      : 'Customer / Group Name'}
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
                  placeholder="Enter customer/group name or pick from passengers"
                  className="min-h-[48px] w-full rounded-2xl border border-slate-200/80 bg-[#EEF2F7] px-4 text-sm font-semibold text-[#111C44] placeholder:text-slate-400 focus:border-[#F47C20] focus:bg-white focus:outline-none"
                />

                {draft.passengers.length > 0 && (
                  <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-3">
                    <select
                      value={
                        draft.passengers.some((p) => p.fullName === draft.customerName)
                          ? draft.customerName
                          : ''
                      }
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const idx = draft.passengers.findIndex(
                          (p) => p.fullName === e.target.value
                        );
                        setCustomerIndex(idx);
                        updateDraft({
                          customerName: e.target.value,
                          umrahGroupName: e.target.value,
                        });
                      }}
                      aria-label="Select Customer from Extracted Passengers"
                      className="min-h-[42px] w-full rounded-xl border border-[#006C35]/40 bg-white px-3 text-xs font-extrabold text-[#162657] focus:border-[#006C35] focus:outline-none"
                    >
                      <option value="">-- Select Customer from Extracted Passengers --</option>
                      {draft.passengers.map((p, idx) => (
                        <option key={`cust-opt-${idx}-${p.passportNo}`} value={p.fullName}>
                          {idx + 1}. {p.fullName}
                        </option>
                      ))}
                    </select>

                    <div className="flex flex-wrap gap-1.5">
                      {draft.passengers.map((p, idx) => {
                        const isCust = draft.customerName === p.fullName;
                        return (
                          <button
                            key={`cust-pill-${idx}-${p.passportNo}`}
                            type="button"
                            onClick={() => {
                              setCustomerIndex(idx);
                              updateDraft({
                                customerName: p.fullName,
                                umrahGroupName: p.fullName,
                              });
                            }}
                            className={`min-h-[32px] rounded-full border px-3 py-1 text-[11px] font-extrabold transition-colors ${
                              isCust
                                ? 'border-[#006C35] bg-[#006C35] text-white'
                                : 'border-slate-300 bg-white text-[#162657] hover:border-[#006C35]'
                            }`}
                          >
                            {idx + 1}. {p.fullName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Section 2 · Standard PassengersDrawer (Exact Same UI & OCR as /driver) */}
            <PassengersDrawer
              passengers={draft.passengers}
              customerIndex={customerIndex}
              onSelectCustomer={(idx) => {
                setCustomerIndex(idx);
                const chosen = idx >= 0 ? draft.passengers[idx]?.fullName : '';
                if (chosen) {
                  updateDraft({ customerName: chosen, umrahGroupName: chosen });
                }
              }}
              onChange={(next) => {
                const prevLen = draft.passengers.length;
                const safeIdx =
                  next.length === 0
                    ? -1
                    : customerIndex < 0 || customerIndex >= next.length
                      ? 0
                      : customerIndex;
                setCustomerIndex(safeIdx);
                const chosenName =
                  safeIdx >= 0 ? next[safeIdx]?.fullName ?? '' : '';
                updateDraft({
                  passengers: next,
                  mutamerCount: String(next.length),
                  ...(chosenName && !draft.customerName
                    ? { customerName: chosenName, umrahGroupName: chosenName }
                    : {}),
                });
                if (next.length > prevLen) {
                  const added = next.length - prevLen;
                  const msg = `Added ${added} passenger${added === 1 ? '' : 's'} to your Kashaf.`;
                  setAssistantReply(msg);
                  speakAssistantReply(msg);
                }
              }}
              onTripMetadataDetected={(meta) => {
                const nextOrigin = meta.originCity && !draft.originCity ? meta.originCity : draft.originCity;
                const nextDest = meta.destinationCity && !draft.destinationCity ? meta.destinationCity : draft.destinationCity;
                const autoCp =
                  nextOrigin && nextDest && !draft.checkpointName
                    ? resolveCheckpointsForRoute(nextOrigin, nextDest)[0]?.nameEn ?? ''
                    : '';
                updateDraft({
                  ...(meta.customerName && !draft.customerName
                    ? {
                        customerName: meta.customerName,
                        umrahGroupName: meta.customerName,
                      }
                    : {}),
                  ...(meta.originCity && !draft.originCity
                    ? { originCity: meta.originCity }
                    : {}),
                  ...(meta.destinationCity && !draft.destinationCity
                    ? { destinationCity: meta.destinationCity }
                    : {}),
                  ...(autoCp ? { checkpointName: autoCp, borderCrossing: autoCp } : {}),
                  ...(meta.tripDate && normalizeIsoDate(meta.tripDate)
                    ? { tripDate: normalizeIsoDate(meta.tripDate) }
                    : {}),
                  ...(meta.tripTime ? { tripTime: meta.tripTime } : {}),
                });
              }}
            />

            {/* Compact 16-Point Safety Inspection Status Pill */}
            <section className="flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-[#006C35]" />
                <span className="text-xs font-black text-[#162657]">
                  16-Point Vehicle Safety Inspection
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  updateDraft({
                    inspectionChecklist: { ...DEFAULT_INSPECTION_CHECKLIST },
                  })
                }
                className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                  passedSafetyCount === 16
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {passedSafetyCount}/16 OK
              </button>
            </section>

            {formError && (
              <div
                role="alert"
                className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-extrabold text-red-700"
              >
                {formError}
              </div>
            )}

            {pdfError && (
              <div
                role="alert"
                className="rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-extrabold text-red-700"
              >
                {pdfError}
              </div>
            )}

            {/* Primary Action Button (Exact Same #F47C20 68px CTA as /driver, No Signature Required) */}
            <button
              type="button"
              disabled={submitting || isGenerating || isSaving}
              onClick={() => void handleGenerateAndSend()}
              className="ft-press flex min-h-[68px] w-full items-center justify-center gap-3 rounded-2xl bg-[#F47C20] px-5 text-lg font-black text-white shadow-lg hover:bg-[#D9650F] disabled:opacity-60 sm:text-xl"
            >
              {submitting || isGenerating ? (
                <FileCheck2 className="h-6 w-6 shrink-0 animate-pulse sm:h-7 sm:w-7" />
              ) : (
                <Send className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" />
              )}
              <span className="truncate">
                {submitting || isGenerating
                  ? locale === 'ar-SA'
                    ? 'جاري إعداد الكشف...'
                    : locale === 'ur-PK'
                      ? 'کَشَف تیار ہو رہا ہے...'
                      : 'Generating Manifest...'
                  : locale === 'ar-SA'
                    ? 'إصدار وإرسال الكشف (PDF)'
                    : locale === 'ur-PK'
                      ? 'کَشَف جاری اور ارسال کریں (PDF)'
                      : 'Generate & Send Manifest (PDF)'}
              </span>
            </button>

            {/* Post-Issue Success & One-Tap WhatsApp Share / View PDF (Exact Match to /driver) */}
            {statusMessage && (
              <div className="space-y-3 rounded-3xl border border-[#162657]/20 bg-white p-5 shadow-[0_8px_24px_rgba(17,28,68,0.05)]">
                <div className="flex items-start gap-2.5 text-sm font-black text-[#162657] sm:text-base">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#F47C20]" />
                  <span className="min-w-0 break-words">{statusMessage}</span>
                </div>

                {issuedHash && lastPdfInput && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      disabled={isSharing}
                      onClick={() => void generateAndShare(lastPdfInput)}
                      className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white shadow-sm sm:text-base"
                    >
                      <Share2 className="h-5 w-5 shrink-0" />
                      <span>
                        {locale === 'ar-SA'
                          ? 'مشاركة واتساب / PDF'
                          : locale === 'ur-PK'
                            ? 'واٹس ایپ شیئر / PDF'
                            : 'WhatsApp Share'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void generateAndSaveLocal(lastPdfInput)}
                      className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-saudi-green bg-surface-pure px-4 text-sm font-black text-saudi-green-dark sm:text-base"
                    >
                      <Download className="h-5 w-5 shrink-0" />
                      <span>
                        {locale === 'ar-SA'
                          ? 'عرض / حفظ PDF'
                          : locale === 'ur-PK'
                            ? 'PDF دیکھیں / محفوظ کریں'
                            : 'View / Save PDF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleNewTrip}
                      className="flex min-h-[58px] items-center justify-center gap-2 rounded-xl border-2 border-slate-400 bg-surface-pure px-4 text-sm font-black text-slate-800 sm:text-base"
                    >
                      <RotateCcw className="h-5 w-5 shrink-0" />
                      <span>
                        {locale === 'ar-SA'
                          ? 'رحلة جديدة'
                          : locale === 'ur-PK'
                            ? 'نیا سفر'
                            : 'New Trip'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </main>

          {/* Permanently Pinned Multi-State Animated Voice Assistant Dock */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
            <div className="pointer-events-auto mx-auto flex max-w-2xl items-center justify-between gap-3 rounded-2xl border-2 border-[#162657]/25 bg-[#111C44]/95 px-3 py-2.5 text-white shadow-2xl backdrop-blur-md">
              <div className="relative shrink-0">
                {!recording && !processingVoice && !isSpeaking && (
                  <span className="pointer-events-none absolute -inset-1 rounded-2xl bg-[#F47C20]/30 blur-xs animate-pulse" />
                )}
                {recording && (
                  <>
                    <span className="pointer-events-none absolute -inset-2 rounded-2xl border-2 border-red-400/70 animate-ping" />
                    <span className="pointer-events-none absolute -inset-1 rounded-2xl bg-red-500/35 animate-pulse" />
                  </>
                )}
                {processingVoice && (
                  <span className="pointer-events-none absolute -inset-1 rounded-2xl border-2 border-dashed border-amber-300 animate-spin" />
                )}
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
                      speakAssistantReply(assistantReply, true);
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
        </LocationRequiredGate>
      )}
    </div>
  );
}
