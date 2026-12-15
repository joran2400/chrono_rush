import en from '../config/i18n/en.json';
import fr from '../config/i18n/fr.json';
import type { Lang } from '../minigames/sdk/types';

const TABLES: Record<Lang, Record<string, string>> = { fr, en };
let current: Lang = 'fr';

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

/** Detects the preferred language from the device (falls back to English). */
export function detectLang(): Lang {
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'en';
  return nav.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

/** Translates a key, replacing {placeholders}. Missing keys return the key itself. */
export function t(key: string, params: Record<string, string | number> = {}): string {
  const raw = TABLES[current][key] ?? TABLES.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}

/** 125.4 -> "2:05". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const LANGS: Lang[] = ['fr', 'en'];

/**
 * One of the phrasings `key.1`, `key.2`… (falls back to `key`), picked with
 * `r` in [0, 1): keeps recurring messages from sounding canned.
 */
export function tVariant(
  key: string,
  r: number,
  params: Record<string, string | number> = {},
): string {
  const table = TABLES[current];
  let n = 0;
  while (table[`${key}.${n + 1}`] !== undefined) n++;
  if (n === 0) return t(key, params);
  return t(`${key}.${1 + Math.min(n - 1, Math.floor(r * n))}`, params);
}
