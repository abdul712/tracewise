import { en, type MessageKey } from './en'
import { es } from './es'

const locales: Record<string, Partial<Record<MessageKey, string>>> = { en, es }

export const LOCALES = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
]
let current = 'en'

export function setLocale(locale: string) {
  current = locales[locale] ? locale : locales[locale.split('-')[0]] ? locale.split('-')[0] : 'en'
}

/** Translate a key, interpolating {name} placeholders. Falls back to English. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let s = locales[current]?.[key] ?? en[key]
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}
