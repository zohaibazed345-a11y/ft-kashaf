'use client';

import * as React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';
import { RoleGate } from '@/components/auth/role-gate';
import { useAuth } from '@/components/providers/auth-provider';
import { useLanguage } from '@/components/providers/language-provider';
import { LiveGpsBar } from '@/components/driver/live-gps-bar';
import { DocumentScanCard } from '@/components/driver/document-scan-card';
import { WizardStep1 } from '@/components/driver/wizard-step-1';
import { WizardStep2 } from '@/components/driver/wizard-step-2';
import { WizardStep3 } from '@/components/driver/wizard-step-3';
import { WizardStep4 } from '@/components/driver/wizard-step-4';
import {
  createEmptyWizardDraft,
  loadActiveWizardDraft,
  saveActiveWizardDraft,
  saveDraftToManifestStore,
  type KashafWizardDraft,
} from '@/lib/driver/wizard-draft';

type WizardStep = 1 | 2 | 3 | 4;

export default function DriverWizardPage() {
  const { user } = useAuth();
  const { dir, isRtl, t } = useLanguage();
  const [step, setStep] = React.useState<WizardStep>(1);
  const [draft, setDraft] = React.useState<KashafWizardDraft>(() =>
    createEmptyWizardDraft(user?.driverId ?? user?.userId ?? '')
  );
  const [draftSavedNotice, setDraftSavedNotice] = React.useState(false);

  React.useEffect(() => {
    void loadActiveWizardDraft().then((saved) => {
      if (saved) {
        setDraft(saved);
      } else if (user) {
        setDraft(createEmptyWizardDraft(user.driverId ?? user.userId));
      }
    });
  }, [user]);

  const updateDraft = React.useCallback((patch: Partial<KashafWizardDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch, updatedAt: Date.now() };
      void saveActiveWizardDraft(next);
      return next;
    });
  }, []);

  const handleSaveDraft = async () => {
    await saveDraftToManifestStore(draft);
    setDraftSavedNotice(true);
    setTimeout(() => setDraftSavedNotice(false), 3000);
  };

  const handleResetNewManifest = () => {
    const fresh = createEmptyWizardDraft(user?.driverId ?? user?.userId ?? '');
    setDraft(fresh);
    void saveActiveWizardDraft(fresh);
    setStep(1);
  };

  const steps: Array<{ num: WizardStep; label: string }> = [
    { num: 1, label: t('wizard.step1_driver_vehicle') },
    { num: 2, label: t('wizard.step2_cargo_waybill') },
    { num: 3, label: t('wizard.step3_route_border') },
    { num: 4, label: t('wizard.step4_inspection_signature') },
  ];

  return (
    <div dir={dir} className="min-h-screen bg-surface-pure text-slate-deep">
      <AppHeader portalMode="DRIVER" />

      <RoleGate allowedRoles={['DRIVER', 'ADMIN']}>
        <main className="mx-auto max-w-3xl space-y-6 px-5 py-6">
          {/* 4-Step Progress Bar */}
          <nav
            aria-label="Wizard progress"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {steps.map((s) => {
              const active = step === s.num;
              const completed = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => s.num <= step && setStep(s.num)}
                  className={`min-h-[56px] rounded-xl border-2 px-3 py-2 text-start text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-saudi-green bg-saudi-green text-surface-pure'
                      : completed
                        ? 'border-saudi-green bg-saudi-green-light text-saudi-green-dark'
                        : 'border-slate-200 bg-surface-muted text-slate-500'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>

          {/* Live GPS Bar */}
          <LiveGpsBar
            manifestId={draft.id}
            vehicleId={draft.vehicleId}
            onGpsCaptured={(stamp) => updateDraft({ gpsStamp: stamp })}
          />

          {draftSavedNotice && (
            <div className="flex items-center gap-2 rounded-xl border-2 border-saudi-green bg-saudi-green-light px-4 py-3 text-sm font-bold text-saudi-green-dark">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>
                {isRtl
                  ? 'تم حفظ المسودة محلياً في جهازك وجدولتها للمزامنة.'
                  : 'Draft saved locally to IndexedDB and queued for sync.'}
              </span>
            </div>
          )}

          {/* Active Step View */}
          {step === 1 && (
            <div className="space-y-4">
              <DocumentScanCard
                onCandidatesDetected={(c) => {
                  if (c.iqamas[0]) {
                    updateDraft({
                      identityType: 'IQAMA',
                      identityNumber: c.iqamas[0],
                    });
                  } else if (c.nationalIds[0]) {
                    updateDraft({
                      identityType: 'NATIONAL_ID',
                      identityNumber: c.nationalIds[0],
                    });
                  } else if (c.borderNumbers[0]) {
                    updateDraft({
                      identityType: 'BORDER_NUMBER',
                      identityNumber: c.borderNumbers[0],
                    });
                  }
                }}
              />
              <WizardStep1
                draft={draft}
                onChange={updateDraft}
                onNext={() => setStep(2)}
              />
            </div>
          )}

          {step === 2 && (
            <WizardStep2
              draft={draft}
              onChange={updateDraft}
              onBack={() => setStep(1)}
              onSaveDraft={handleSaveDraft}
              onNext={() => setStep(3)}
            />
          )}

          {step === 3 && (
            <WizardStep3
              draft={draft}
              onChange={updateDraft}
              onBack={() => setStep(2)}
              onNext={() => setStep(4)}
            />
          )}

          {step === 4 && (
            <WizardStep4
              draft={draft}
              onChange={updateDraft}
              onBack={() => setStep(3)}
              onResetNewManifest={handleResetNewManifest}
            />
          )}
        </main>
      </RoleGate>
    </div>
  );
}
