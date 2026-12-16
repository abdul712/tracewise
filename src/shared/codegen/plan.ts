import { describeStep, pickLocator } from '../locators'
import type { Locator, Session, Step } from '../types'

export type Naming = 'camel' | 'snake' | 'pascal'

export interface Target {
  /** All recorded locators; generators pick the one that suits their framework. */
  locators: Locator[]
  /** Human name used for page-object members and data keys. */
  name: string
  page: string
}

export type Value = { kind: 'literal'; value: string } | { kind: 'env'; name: string } | { kind: 'data'; key: string; sample: string }

export type Op =
  | { kind: 'goto'; url: string; stepId?: string }
  | { kind: 'click' | 'dblclick' | 'check' | 'uncheck'; target: Target; stepId: string }
  | { kind: 'fill'; target: Target; value: Value; stepId: string }
  | { kind: 'select'; target: Target; value: Value; stepId: string }
  | { kind: 'press'; target: Target | null; key: string; stepId: string }
  | { kind: 'upload'; target: Target; file: string; stepId: string }
  | { kind: 'expectVisible'; target: Target; stepId: string }
  | { kind: 'expectText' | 'expectValue'; target: Target; expected: string; stepId: string }
  | { kind: 'expectUrl'; url: string; stepId: string }
  | { kind: 'comment'; text: string; stepId?: string }

export interface PlanOptions {
  locatorOrder: Locator['kind'][]
  naming: Naming
  dataDriven: boolean
}

export interface Plan {
  title: string
  slug: string
  startUrl: string
  ops: Op[]
  envVars: string[]
  /** Data-driven sample row (data key → recorded value). */
  data: Record<string, string>
  /** Ops that perform the login, and the URL to open once logged in. */
  login: { ops: Op[]; loginUrl: string; afterUrl: string } | null
  testIdAttribute: string | null
}

export function words(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
}

export function ident(s: string, naming: Naming): string {
  const w = words(s)
  if (!w.length) return naming === 'pascal' ? 'Element' : 'element'
  let out: string
  if (naming === 'snake') out = w.join('_')
  else if (naming === 'pascal') out = w.map((x) => x[0].toUpperCase() + x.slice(1)).join('')
  else out = w[0] + w.slice(1).map((x) => x[0].toUpperCase() + x.slice(1)).join('')
  return /^[0-9]/.test(out) ? `_${out}` : out
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'session'
  )
}

export function pageOf(url: string): string {
  try {
    const u = new URL(url)
    const last = u.pathname.split('/').filter(Boolean).pop() ?? ''
    return last.replace(/\.(html?|php|aspx?)$/, '') || 'home'
  } catch {
    return 'page'
  }
}

function targetName(locators: Locator[], fallback: string): string {
  const l = pickLocator(locators, ['testid', 'label', 'role', 'placeholder', 'alt', 'title', 'text', 'css'])
  if (!l) return fallback
  switch (l.kind) {
    case 'role':
      return `${l.name ?? ''} ${l.role === 'button' ? 'button' : l.role === 'link' ? 'link' : ''}`.trim() || l.role
    case 'css':
      return l.value.replace(/[#.[\]="'>:()-]+/g, ' ').trim().split(' ').slice(-2).join(' ') || fallback
    case 'screen':
      return l.text ?? fallback
    default:
      return l.value
  }
}

/** Turn a label like "Password" into an env var name like TW_PASSWORD. */
export function envVarName(locators: Locator[], taken: Set<string>): string {
  const raw = targetName(locators, 'secret')
  const base = 'TW_' + (raw || 'SECRET').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  let name = base
  let n = 2
  while (taken.has(name)) name = `${base}_${n++}`
  taken.add(name)
  return name
}

const ACTIONS = new Set(['navigate', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'select', 'press', 'upload', 'assert', 'note', 'fail'])

/** Steps → a framework-neutral list of operations. */
export function buildPlan(session: Pick<Session, 'title' | 'startUrl'>, steps: Step[], opts: PlanOptions): Plan {
  const ops: Op[] = []
  const envVars: string[] = []
  const taken = new Set<string>()
  const data: Record<string, string> = {}
  const dataKeys = new Set<string>()
  let testIdAttribute: string | null = null
  let navigated = false

  const target = (s: Step): Target => {
    const t = { locators: s.locators, name: targetName(s.locators, s.action), page: pageOf(s.url) }
    const tid = s.locators.find((l): l is Extract<Locator, { kind: 'testid' }> => l.kind === 'testid')
    if (tid && !testIdAttribute) testIdAttribute = tid.attribute ?? 'data-testid'
    return t
  }
  const valueFor = (s: Step, t: Target): Value => {
    if (s.secret) {
      const name = envVarName(s.locators, taken)
      envVars.push(name)
      return { kind: 'env', name }
    }
    const v = s.value ?? ''
    if (!opts.dataDriven) return { kind: 'literal', value: v }
    let key = ident(t.name, opts.naming)
    let n = 2
    while (dataKeys.has(key)) key = `${ident(t.name, opts.naming)}${opts.naming === 'snake' ? '_' : ''}${n++}`
    dataKeys.add(key)
    data[key] = v
    return { kind: 'data', key, sample: v }
  }

  for (const s of steps) {
    if (!ACTIONS.has(s.action)) continue
    const has = s.locators.some((l) => l.kind !== 'screen')
    if (['click', 'dblclick', 'check', 'uncheck', 'fill', 'select', 'press', 'upload'].includes(s.action) && !navigated) {
      ops.push({ kind: 'goto', url: session.startUrl || s.url })
      navigated = true
    }
    switch (s.action) {
      case 'navigate':
        ops.push({ kind: 'goto', url: s.url, stepId: s.id })
        navigated = true
        break
      case 'click':
      case 'dblclick':
      case 'check':
      case 'uncheck':
        if (has) ops.push({ kind: s.action, target: target(s), stepId: s.id })
        else ops.push({ kind: 'comment', text: `${describeStep(s)} (no stable locator)`, stepId: s.id })
        break
      case 'fill':
        if (has) {
          const t = target(s)
          ops.push({ kind: 'fill', target: t, value: valueFor(s, t), stepId: s.id })
        }
        break
      case 'select':
        if (has) {
          const t = target(s)
          ops.push({ kind: 'select', target: t, value: valueFor(s, t), stepId: s.id })
        }
        break
      case 'press':
        ops.push({ kind: 'press', target: has ? target(s) : null, key: s.key ?? 'Enter', stepId: s.id })
        break
      case 'upload':
        if (has) ops.push({ kind: 'upload', target: target(s), file: s.value ?? 'file', stepId: s.id })
        break
      case 'assert': {
        const a = s.assertion
        if (!a) break
        if (a.kind === 'url') ops.push({ kind: 'expectUrl', url: a.expected ?? s.url, stepId: s.id })
        else if (a.kind === 'api') ops.push({ kind: 'comment', text: `Verified: ${a.expected ?? 'API response'}`, stepId: s.id })
        else if (!has) ops.push({ kind: 'comment', text: 'Assertion on an element without a stable locator', stepId: s.id })
        else if (a.kind === 'text') ops.push({ kind: 'expectText', target: target(s), expected: a.expected ?? '', stepId: s.id })
        else if (a.kind === 'value') ops.push({ kind: 'expectValue', target: target(s), expected: a.expected ?? '', stepId: s.id })
        else ops.push({ kind: 'expectVisible', target: target(s), stepId: s.id })
        break
      }
      case 'note':
        ops.push({ kind: 'comment', text: `Note (${s.noteTag ?? 'note'}): ${s.value ?? s.description}`, stepId: s.id })
        break
      case 'fail':
        ops.push({ kind: 'comment', text: `Tester marked this point as failed: ${s.value ?? s.description}`, stepId: s.id })
        break
    }
  }
  if (!navigated && session.startUrl) ops.unshift({ kind: 'goto', url: session.startUrl })

  return { title: session.title || 'Recorded session', slug: slugify(session.title), startUrl: session.startUrl, ops, envVars, data, login: detectLogin(ops, steps), testIdAttribute }
}

/** The login is everything up to the submit that follows the first secret field. */
export function detectLogin(ops: Op[], steps: Step[]): Plan['login'] {
  const secretIdx = ops.findIndex((o) => o.kind === 'fill' && o.value.kind === 'env')
  if (secretIdx < 0) return null
  const submitIdx = ops.findIndex((o, i) => i > secretIdx && (o.kind === 'click' || o.kind === 'press'))
  if (submitIdx < 0) return null
  const loginUrl = ops.slice(0, secretIdx).reverse().find((o): o is Extract<Op, { kind: 'goto' }> => o.kind === 'goto')?.url ?? ''
  const submitStep = steps.findIndex((s) => s.id === (ops[submitIdx] as { stepId: string }).stepId)
  const after = steps.slice(submitStep + 1).find((s) => s.url && s.url !== loginUrl && !s.url.startsWith('screen:'))
  if (!after) return null
  return { ops: ops.slice(0, submitIdx + 1), loginUrl, afterUrl: after.url }
}
