import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enUS from './en-US.json';
import arSA from './ar-SA.json';

export type SupportedLocale = 'en-US' | 'ar-SA';
export type TextDirection = 'ltr' | 'rtl';

export const DEFAULT_LOCALE: SupportedLocale = 'en-US';
export const LOCALE_STORAGE_KEY = 'ft_kashaf_locale';

export function getDirectionForLocale(locale: SupportedLocale): TextDirection {
  return locale === 'ar-SA' ? 'rtl' : 'ltr';
}

export function getHtmlLangForLocale(locale: SupportedLocale): 'ar' | 'en' {
  return locale === 'ar-SA' ? 'ar' : 'en';
}

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      'en-US': { translation: enUS },
      'ar-SA': { translation: arSA },
    },
    lng: DEFAULT_LOCALE,
    fallbackLng: DEFAULT_LOCALE,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });
}

export default i18n;
