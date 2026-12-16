import type { MaskRule } from './types'

export const REDACTED = '[REDACTED]'

/** Built-in patterns applied before any AI call, export or tracker upload. */
const BUILTIN: { name: string; re: RegExp }[] = [
  { name: 'bearer', re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { name: 'api-key', re: /\b(sk|pk|rk|ghp|gho|github_pat|xox[abpr]|AKIA|AIza)[-_A-Za-z0-9]{12,}\b/g },
  { name: 'secret-param', re: /([?&](?:token|access_token|api_key|apikey|key|password|pwd|secret|session|sig|signature|code)=)[^&#\s"']+/gi },
  { name: 'secret-json', re: /("(?:password|passwd|pwd|token|accessToken|refreshToken|apiKey|secret|authorization|cookie)"\s*:\s*")[^"]*(")/gi },
  { name: 'card', re: /\b\d(?:[ -]?\d){12,18}\b/g },
  { name: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
]

function luhn(digits: string): boolean {
  let sum = 0
  let dbl = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (dbl) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    dbl = !dbl
  }
  return sum % 10 === 0
}

export interface RedactOptions {
  rules?: MaskRule[]
  /** Literal values known to be secret (e.g. typed into password fields). */
  secrets?: string[]
  emails?: boolean
}

/** Mask secrets and personal data in free text. Safe to call repeatedly. */
export function redactText(input: string, opts: RedactOptions = {}): string {
  if (!input) return input
  let out = input
  for (const s of opts.secrets ?? []) {
    if (s && s.length >= 3) out = out.split(s).join(REDACTED)
  }
  for (const { name, re } of BUILTIN) {
    if (name === 'email' && opts.emails === false) continue
    re.lastIndex = 0
    if (name === 'secret-param') out = out.replace(re, `$1${REDACTED}`)
    else if (name === 'secret-json') out = out.replace(re, `$1${REDACTED}$2`)
    else if (name === 'card') out = out.replace(re, (m) => (luhn(m.replace(/\D/g, '')) ? REDACTED : m))
    else if (name === 'bearer') out = out.replace(re, `$1 ${REDACTED}`)
    else out = out.replace(re, REDACTED)
  }
  for (const rule of opts.rules ?? []) {
    if (rule.kind !== 'regex') continue
    try {
      out = out.replace(new RegExp(rule.value, 'g'), REDACTED)
    } catch {
      // An invalid user regex must never break redaction of everything else.
    }
  }
  return out
}

/** Deep-redact every string inside a JSON-compatible value. */
export function redactDeep<T>(value: T, opts: RedactOptions = {}): T {
  if (typeof value === 'string') return redactText(value, opts) as T
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, opts)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, opts)
    return out as T
  }
  return value
}
