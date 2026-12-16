import type { Emitted } from './drivers/types'

/**
 * Actions reported by the page under test. The injected capture script sends them, but
 * any script on that page can call the same binding, so treat every field as untrusted:
 * keep plain JSON only, bound strings, arrays and depth, and drop anything malformed.
 */
const MAX_TEXT = 4000
const MAX_ITEMS = 25
const MAX_DEPTH = 4

function clean(v: unknown, depth: number): unknown {
  if (typeof v === 'string') return v.slice(0, MAX_TEXT)
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'boolean' || v === null) return v
  if (depth >= MAX_DEPTH || typeof v !== 'object') return undefined
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS).map((x) => clean(x, depth + 1)).filter((x) => x !== undefined)
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
    const c = clean(x, depth + 1)
    if (c !== undefined) out[k] = c
  }
  return out
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function sanitizeEmitted(raw: unknown): Emitted | null {
  if (!isObj(raw) || typeof raw.type !== 'string' || raw.type.length > 40) return null
  // Screen mode attaches the frame itself; only a real Buffer from the driver is kept.
  const screenshot = Buffer.isBuffer(raw.screenshot) ? raw.screenshot : undefined
  const p = clean({ ...raw, screenshot: undefined }, 0) as Record<string, unknown>
  const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : undefined)
  const locators = Array.isArray(p.locators) ? p.locators.filter((l): l is Emitted['locators'] extends (infer L)[] | undefined ? L : never => isObj(l) && typeof l.kind === 'string') : undefined
  const rect = (v: unknown) => (isObj(v) && ['x', 'y', 'width', 'height'].every((k) => typeof v[k] === 'number') ? (v as unknown as Emitted['bbox']) : undefined)
  const viewport = isObj(p.viewport) && typeof p.viewport.width === 'number' && typeof p.viewport.height === 'number' ? (p.viewport as Emitted['viewport']) : undefined
  const kind = ['visible', 'text', 'value'].includes(str('kind') ?? '') ? (str('kind') as Emitted['kind']) : undefined
  return {
    type: p.type as string,
    locators,
    element: isObj(p.element) ? (p.element as Emitted['element']) : undefined,
    bbox: rect(p.bbox),
    viewport,
    url: str('url'),
    title: str('title'),
    value: str('value'),
    secret: p.secret === true,
    key: str('key'),
    kind,
    expected: str('expected'),
    text: str('text'),
    description: str('description'),
    screenshot,
    ts: typeof p.ts === 'number' ? p.ts : undefined,
  }
}
