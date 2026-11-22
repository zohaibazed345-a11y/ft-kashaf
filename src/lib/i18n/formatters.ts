import type { SupportedLocale } from '@/locales/i18n';

export function formatKashafDateTime(
  dateInput: Date | string | number,
  locale: SupportedLocale
): string {
  const date =
    dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '-';

  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatWeightKg(
  weight: number | string,
  locale: SupportedLocale
): string {
  const numeric = typeof weight === 'number' ? weight : Number(weight);
  if (Number.isNaN(numeric)) return '-';
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  }).format(numeric);
  return locale === 'ur-PK' ? `${formatted} کلوگرام` : `${formatted} kg`;
}

export function formatSpeedKmh(
  speed: number | string | null | undefined,
  locale: SupportedLocale
): string {
  if (speed === null || speed === undefined) return '-';
  const numeric = typeof speed === 'number' ? speed : Number(speed);
  if (Number.isNaN(numeric)) return '-';
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(numeric);
  return locale === 'ur-PK' ? `${formatted} کلومیٹر/گھنٹہ` : `${formatted} km/h`;
}

export function getLocalizedLabel(
  arValue: string | null | undefined,
  enValue: string | null | undefined,
  locale: SupportedLocale
): string {
  if (locale === 'ur-PK') {
    return arValue?.trim() || enValue?.trim() || '-';
  }
  return enValue?.trim() || arValue?.trim() || '-';
}
