import { locatorLabel, pickLocator } from './locators'
import type { Session, Step, TestCase } from './types'

function pageName(url: string): string {
  try {
    const u = new URL(url)
    const path = u.pathname.replace(/\/+$/, '')
    return path ? path.split('/').filter(Boolean).join(' / ') : u.host
  } catch {
    return url
  }
}

function expectedFor(step: Step, next?: Step): string {
  if (next?.action === 'assert') {
    const text = next.description.replace(/^Verify /, '')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
  if (step.status === 'failed') return 'The action completes without errors'
  switch (step.action) {
    case 'navigate':
      return 'The page loads without errors'
    case 'fill':
      return 'The value is accepted'
    case 'select':
      return 'The option is selected'
    case 'check':
      return 'The option is checked'
    case 'uncheck':
      return 'The option is unchecked'
    case 'press':
      return 'The input is submitted'
    default:
      if (next && next.url !== step.url) return `The ${pageName(next.url)} page opens`
      return 'The application responds as expected'
  }
}

const LABEL_ORDER = ['label', 'role', 'placeholder', 'text', 'alt', 'title', 'testid', 'css'] as const

function actionText(s: Step): string {
  const target = locatorLabel(pickLocator(s.locators, [...LABEL_ORDER]))
  if (s.action === 'fill') return `Enter a value in ${target}`
  if (s.action === 'select') return `Select an option in ${target}`
  return s.description
}

const ACTIONABLE = new Set(['navigate', 'click', 'dblclick', 'fill', 'select', 'check', 'uncheck', 'press', 'upload'])

/**
 * Deterministic manual test case: the whole session as one end-to-end case, in the
 * order the tester performed it, with assertions folded in as expected results.
 * AI can rewrite it, but this works offline with no key.
 */
export function buildTestCases(session: Pick<Session, 'title' | 'startUrl' | 'environment'>, steps: Step[]): TestCase[] {
  const used = steps.filter((s) => ACTIONABLE.has(s.action) || s.action === 'assert')
  const out: TestCase['steps'] = []
  // Index of the output step whose expected result is still the default (no assertion yet).
  let foldInto = -1
  let folded = false
  used.forEach((s, i) => {
    if (s.action === 'assert') {
      const text = s.description.replace(/^Verify /, '')
      const expected = text.charAt(0).toUpperCase() + text.slice(1)
      if (foldInto < 0) {
        out.push({ action: s.description, expected: 'The check passes' })
        return
      }
      // The first assertion after a step replaces its default; later ones are added to it.
      out[foldInto].expected = folded ? `${out[foldInto].expected}; ${text}` : expected
      folded = true
      return
    }
    out.push({
      action: actionText(s),
      data: s.action === 'fill' || s.action === 'select' ? (s.secret ? 'valid secret value' : s.value) : undefined,
      expected: expectedFor(s, used.slice(i + 1).find((n) => n.action !== 'assert')),
    })
    foldInto = out.length - 1
    folded = false
  })
  if (!out.length) return []
  return [
    {
      id: 'TC-001',
      title: session.title?.trim() || `End-to-end flow on ${pageName(session.startUrl)}`,
      preconditions: [session.environment ? `Environment: ${session.environment}` : `Application is reachable at ${session.startUrl}`],
      steps: out,
      stepIds: used.map((s) => s.id),
    },
  ]
}

export function testCasesToMarkdown(cases: TestCase[]): string {
  return cases
    .map((c) => {
      const rows = c.steps
        .map((s, i) => `| ${i + 1} | ${s.action.replace(/\|/g, '\\|')} | ${(s.data ?? '').replace(/\|/g, '\\|')} | ${s.expected.replace(/\|/g, '\\|')} |`)
        .join('\n')
      return `### ${c.id} — ${c.title}\n\n**Preconditions:** ${c.preconditions.join('; ') || 'None'}\n\n| # | Action | Data | Expected result |\n| --- | --- | --- | --- |\n${rows}\n`
    })
    .join('\n')
}

/** Spreadsheet apps run cells that start with these as formulas; recorded text is untrusted. */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
}

export function testCasesToCsv(cases: TestCase[]): string {
  const esc = (v: string) => `"${safeCell(v).replace(/"/g, '""')}"`
  const rows = ['ID,Title,Preconditions,Step,Action,Data,Expected']
  for (const c of cases) {
    c.steps.forEach((s, i) =>
      rows.push([c.id, c.title, c.preconditions.join('; '), String(i + 1), s.action, s.data ?? '', s.expected].map(esc).join(',')),
    )
  }
  return rows.join('\n')
}

/** Rows for a spreadsheet: one row per step, the case columns filled on its first row only. */
export function testCaseRows(cases: TestCase[]): string[][] {
  const rows: string[][] = []
  for (const c of cases) {
    c.steps.forEach((s, i) =>
      rows.push([i ? '' : c.id, i ? '' : c.title, i ? '' : c.preconditions.join('; '), String(i + 1), s.action, s.data ?? '', s.expected].map(safeCell)),
    )
  }
  return rows
}

const oneLine = (v: string) => v.replace(/\s+/g, ' ').trim()
const lower = (v: string) => (/^[A-Z][a-z]/.test(v) ? v.charAt(0).toLowerCase() + v.slice(1) : v)

/** Gherkin feature (Xray, Zephyr Scale and other BDD tools import .feature files). */
export function testCasesToGherkin(cases: TestCase[], feature: string): string {
  const lines = [`Feature: ${oneLine(feature) || 'Recorded session'}`, '']
  for (const c of cases) {
    lines.push(`  Scenario: ${oneLine(c.title)}`)
    c.preconditions.forEach((p, i) => lines.push(`    ${i ? 'And' : 'Given'} ${lower(oneLine(p))}`))
    c.steps.forEach((s, i) => {
      const data = s.data ? ` with "${oneLine(s.data).replace(/"/g, '\\"')}"` : ''
      lines.push(`    ${i ? 'And' : 'When'} ${lower(oneLine(s.action))}${data}`)
      lines.push(`    Then ${lower(oneLine(s.expected))}`)
    })
    lines.push('')
  }
  return lines.join('\n')
}

export function testCasesToJson(cases: TestCase[]): string {
  return JSON.stringify({ cases: cases.map(({ stepIds: _ids, ...c }) => c) }, null, 2)
}
