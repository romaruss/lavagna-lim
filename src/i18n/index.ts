import { computed, ref } from 'vue';
import de from './locales/de';
import en from './locales/en';
import fr from './locales/fr';
import it, { type MessageKey } from './locales/it';

export type { MessageKey };

export type SupportedLocale = 'it' | 'en' | 'fr' | 'de';
export type MessageParams = Record<string, string | number>;

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['it', 'en', 'fr', 'de'];

export const LOCALE_TAGS: Record<SupportedLocale, string> = {
  it: 'it-IT',
  en: 'en-US',
  fr: 'fr-FR',
  de: 'de-DE',
};

export const LOCALE_STORAGE_KEY = 'lavagna-locale';

const MESSAGES: Record<SupportedLocale, Record<MessageKey, string>> = {
  it,
  en,
  fr,
  de,
};

type PluralBase = {
  [K in MessageKey]: K extends `${infer Base}.one` ? Base : never;
}[MessageKey];

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && SUPPORTED_LOCALES.includes(value as SupportedLocale);
}

function detectLocale(): SupportedLocale {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isSupportedLocale(saved)) return saved;
    } catch {}
  }
  if (typeof navigator !== 'undefined') {
    const candidates = [...(navigator.languages ?? []), navigator.language].filter(
      (code): code is string => Boolean(code),
    );
    for (const candidate of candidates) {
      const base = candidate.toLowerCase().split(/[-_]/)[0];
      if (isSupportedLocale(base)) return base;
    }
  }
  return 'it';
}

const current = ref<SupportedLocale>(detectLocale());

export const locale = computed<SupportedLocale>(() => current.value);
export const localeTag = computed<string>(() => LOCALE_TAGS[current.value]);

export function currentLocaleTag(): string {
  return LOCALE_TAGS[current.value];
}

export function t(key: MessageKey, params?: MessageParams): string {
  const message = MESSAGES[current.value][key] ?? it[key] ?? key;
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

export function tc(base: PluralBase, count: number, params?: MessageParams): string {
  const category = new Intl.PluralRules(LOCALE_TAGS[current.value]).select(count);
  const key = `${base}.${category === 'one' ? 'one' : 'other'}` as MessageKey;
  return t(key, { ...params, count });
}

function applyDocumentLocale(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = LOCALE_TAGS[current.value];
  document.title = t('app.title');
}

export function setLocale(next: SupportedLocale): void {
  if (!isSupportedLocale(next) || next === current.value) {
    applyDocumentLocale();
    return;
  }
  current.value = next;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  } catch {}
  applyDocumentLocale();
}

applyDocumentLocale();
