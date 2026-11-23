import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enUS from './en-US.json';
import urPK from './ur-PK.json';
import arSA from './ar-SA.json';

export type SupportedLocale = 'ur-PK' | 'en-US' | 'ar-SA';
export type TextDirection = 'ltr' | 'rtl';

export const DEFAULT_LOCALE: SupportedLocale = 'ur-PK';
export const LOCALE_STORAGE_KEY = 'ft_kashaf_locale_v2';

export function getDirectionForLocale(locale: SupportedLocale): TextDirection {
  return locale === 'ur-PK' || locale === 'ar-SA' ? 'rtl' : 'ltr';
}

export function getHtmlLangForLocale(locale: SupportedLocale): 'ur' | 'en' | 'ar' {
  if (locale === 'ar-SA') return 'ar';
  return locale === 'ur-PK' ? 'ur' : 'en';
}

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: {
      'ur-PK': { translation: urPK },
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
