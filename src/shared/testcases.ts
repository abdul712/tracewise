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
 * Deterministic manual test cases: one case per page visited, assertions folded in
 * as expected results. AI can rewrite these, but this works offline with no key.
 */
export function buildTestCases(session: Pick<Session, 'title' | 'startUrl' | 'environment'>, steps: Step[]): TestCase[] {
  const groups: { page: string; steps: Step[] }[] = []
  for (const step of steps) {
    if (!ACTIONABLE.has(step.action) && step.action !== 'assert') continue
    const page = pageName(step.url)
    const last = groups[groups.length - 1]
    if (!last || (step.action === 'navigate' && last.page !== page) || (last.page !== page && step.action !== 'assert')) {
      groups.push({ page, steps: [step] })
    } else {
      last.steps.push(step)
    }
  }

  return groups
    .filter((g) => g.steps.some((s) => s.action !== 'navigate' || g.steps.length === 1))
    .map((g, gi) => {
      const out: TestCase['steps'] = []
      g.steps.forEach((s, i) => {
        if (s.action === 'assert') {
          // Assertions become the expected result of the previous step when possible.
          if (out.length) return
          out.push({ action: s.description, expected: 'The check passes' })
          return
        }
        out.push({
          action: actionText(s),
          data: s.action === 'fill' || s.action === 'select' ? (s.secret ? 'valid secret value' : s.value) : undefined,
          expected: expectedFor(s, g.steps[i + 1]),
        })
      })
      return {
        id: `TC-${String(gi + 1).padStart(3, '0')}`,
        title: `${session.title || 'Session'}: ${g.page}`,
        preconditions: [
          session.environment ? `Environment: ${session.environment}` : `Application is reachable at ${session.startUrl}`,
        ],
        steps: out,
        stepIds: g.steps.map((s) => s.id),
      }
    })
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

export function testCasesToCsv(cases: TestCase[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const rows = ['ID,Title,Preconditions,Step,Action,Data,Expected']
  for (const c of cases) {
    c.steps.forEach((s, i) =>
      rows.push([c.id, c.title, c.preconditions.join('; '), String(i + 1), s.action, s.data ?? '', s.expected].map(esc).join(',')),
    )
  }
  return rows.join('\n')
}
