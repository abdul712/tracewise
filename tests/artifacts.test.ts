import { beforeEach, describe, expect, it } from 'vitest'
import { buildFallbackDefect, defectToMarkdown } from '../src/shared/defect'
import { buildReportHtml, reportStats } from '../src/shared/report'
import { buildTestCases, testCaseRows, testCasesToCsv, testCasesToGherkin, testCasesToJson } from '../src/shared/testcases'
import { event, resetSteps, session, step } from './fixtures'

describe('test cases', () => {
  beforeEach(resetSteps)

  it('builds one end-to-end case in recorded order and folds assertions into expected results', () => {
    const steps = [
      step({ action: 'navigate', url: 'https://shop.example.com/login', description: 'Open https://shop.example.com/login' }),
      step({ action: 'fill', url: 'https://shop.example.com/login', locators: [{ kind: 'label', value: 'Email' }], value: 'qa@example.com', description: 'Enter email' }),
      step({ action: 'click', url: 'https://shop.example.com/login', description: 'Click "Sign in" button' }),
      step({ action: 'assert', url: 'https://shop.example.com/login', description: 'Verify the URL is /account', assertion: { kind: 'url', expected: '/account' } }),
      step({ action: 'assert', url: 'https://shop.example.com/login', description: 'Verify "Welcome" is visible' }),
      step({ action: 'navigate', url: 'https://shop.example.com/cart', description: 'Open cart' }),
      step({ action: 'click', url: 'https://shop.example.com/cart', description: 'Click "Checkout" button' }),
      step({ action: 'note', status: 'info', description: 'Looks slow' }),
    ]
    const cases = buildTestCases(session, steps)
    expect(cases).toHaveLength(1)
    expect(cases[0].title).toBe('Checkout flow')
    expect(cases[0].steps.map((s) => s.action)).toEqual(['Open https://shop.example.com/login', 'Enter a value in "Email"', 'Click "Sign in" button', 'Open cart', 'Click "Checkout" button'])
    expect(cases[0].steps[1]).toEqual({ action: 'Enter a value in "Email"', data: 'qa@example.com', expected: 'The value is accepted' })
    expect(cases[0].steps[2].expected).toBe('The URL is /account; "Welcome" is visible')
    expect(cases[0].stepIds).toHaveLength(7)
    expect(testCasesToCsv(cases).split('\n')[0]).toBe('ID,Title,Preconditions,Step,Action,Data,Expected')
  })

  it('returns no case for a session without actions', () => {
    expect(buildTestCases(session, [step({ action: 'note', status: 'info' })])).toEqual([])
  })

  it('writes Gherkin, JSON and formula-safe spreadsheet cells', () => {
    const cases = buildTestCases(session, [
      step({ action: 'fill', locators: [{ kind: 'label', value: 'Coupon' }], value: '=HYPERLINK("http://x")', description: 'x' }),
      step({ action: 'click', description: 'Click "Apply" button' }),
    ])
    expect(testCasesToCsv(cases)).toContain('"\'=HYPERLINK(""http://x"")"')
    expect(testCaseRows(cases)[0][5]).toBe('\'=HYPERLINK("http://x")')
    expect(testCaseRows(cases)[1][0]).toBe('')
    const feature = testCasesToGherkin(cases, 'Checkout flow')
    expect(feature).toContain('Feature: Checkout flow')
    expect(feature).toContain('  Scenario: Checkout flow')
    expect(feature).toContain('    When enter a value in "Coupon" with "=HYPERLINK(\\"http://x\\")"')
    expect(feature).toContain('    And click "Apply" button')
    expect(JSON.parse(testCasesToJson(cases)).cases[0]).not.toHaveProperty('stepIds')
  })

  it('never exposes secret values', () => {
    const cases = buildTestCases(session, [step({ action: 'fill', locators: [{ kind: 'label', value: 'Password' }], secret: true, description: 'x' })])
    expect(cases[0].steps[0].data).toBe('valid secret value')
  })
})

describe('fallback defect', () => {
  beforeEach(resetSteps)

  it('builds a complete defect from the failing step and its network error', () => {
    const steps = [
      step({ action: 'navigate', description: 'Open https://shop.example.com/' }),
      step({ action: 'click', description: 'Click "Place order" button', status: 'failed', flags: ['HTTP 500 on POST /api/orders'], timestamp: 1_700_000_004_000 }),
    ]
    const d = buildFallbackDefect(session, steps, [event({})], steps[1])
    expect(d.title).toBe('POST /api/orders returns 500')
    expect(d.summary).toBe('While testing "Checkout flow": POST /api/orders returns 500, right after the step: Click "Place order" button.')
    expect(d.severity).toBe('critical')
    expect(d.stepsToReproduce).toEqual(['Open https://shop.example.com/', 'Click "Place order" button'])
    expect(d.environment).toContain('Build: 1.4.2')
    expect(defectToMarkdown(d)).toContain('## Steps to reproduce\n1. Open https://shop.example.com/')
  })
})

describe('report', () => {
  beforeEach(resetSteps)

  it('computes verdict and escapes HTML', () => {
    const steps = [step({ action: 'click', description: '<script>alert(1)</script>', status: 'failed' }), step({ action: 'note', status: 'info' })]
    expect(reportStats(steps)).toEqual({ total: 1, passed: 0, failed: 1, warnings: 0, verdict: 'failed' })
    const html = buildReportHtml({ session, steps, events: [], defects: [], cases: [], images: {}, appVersion: '0.1.0', generatedAt: session.endedAt! })
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('class="verdict failed"')
  })
})
