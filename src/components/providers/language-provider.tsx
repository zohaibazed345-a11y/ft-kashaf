'use client';

import * as React from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import i18n, {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  getDirectionForLocale,
  getHtmlLangForLocale,
  type SupportedLocale,
  type TextDirection,
} from '@/locales/i18n';

interface LanguageContextValue {
  locale: SupportedLocale;
  dir: TextDirection;
  isRtl: boolean;
  setLocale: (nextLocale: SupportedLocale) => void;
  toggleLocale: () => void;
  t: (key: string) => string;
}

const LanguageContext = React.createContext<LanguageContextValue | null>(null);

function isSupportedLocale(value: string | null): value is SupportedLocale {
  return value === 'ur-PK' || value === 'en-US' || value === 'ar-SA';
}

function applyDocumentDirection(locale: SupportedLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = getHtmlLangForLocale(locale);
  document.documentElement.dir = getDirectionForLocale(locale);
}

function LanguageStateProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [locale, setLocaleState] = React.useState<SupportedLocale>(DEFAULT_LOCALE);

  React.useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      const initial: SupportedLocale = isSupportedLocale(stored)
        ? stored
        : DEFAULT_LOCALE;
      setLocaleState(initial);
      void i18n.changeLanguage(initial);
      applyDocumentDirection(initial);
    } catch {
      applyDocumentDirection(DEFAULT_LOCALE);
    }
  }, []);

  const setLocale = React.useCallback((nextLocale: SupportedLocale) => {
    setLocaleState(nextLocale);
    void i18n.changeLanguage(nextLocale);
    applyDocumentDirection(nextLocale);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const toggleLocale = React.useCallback(() => {
    const next: SupportedLocale =
      locale === 'ur-PK' ? 'en-US' : locale === 'en-US' ? 'ar-SA' : 'ur-PK';
    setLocale(next);
  }, [locale, setLocale]);

  const dir = getDirectionForLocale(locale);
  const isRtl = dir === 'rtl';

  const value = React.useMemo<LanguageContextValue>(
    () => ({
      locale,
      dir,
      isRtl,
      setLocale,
      toggleLocale,
      t: (key: string) => t(key),
    }),
    [locale, dir, isRtl, setLocale, toggleLocale, t]
  );

  return (
    <LanguageContext.Provider value={value}>
      <div dir={dir} className="min-h-screen">
        {children}
      </div>
    </LanguageContext.Provider>
  );
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  return (
    <I18nextProvider i18n={i18n}>
      <LanguageStateProvider>{children}</LanguageStateProvider>
    </I18nextProvider>
  );
}

export function useLanguage(): LanguageContextValue {
  const context = React.useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
