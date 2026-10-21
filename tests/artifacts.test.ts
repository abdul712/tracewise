import { beforeEach, describe, expect, it } from 'vitest'
import { buildFallbackDefect, defectToMarkdown } from '../src/shared/defect'
import { buildReportHtml, reportStats } from '../src/shared/report'
import { buildTestCases, testCasesToCsv } from '../src/shared/testcases'
import { event, resetSteps, session, step } from './fixtures'

describe('test cases', () => {
  beforeEach(resetSteps)

  it('groups steps by page and folds assertions into expected results', () => {
    const steps = [
      step({ action: 'navigate', url: 'https://shop.example.com/login', description: 'Open https://shop.example.com/login' }),
      step({ action: 'fill', url: 'https://shop.example.com/login', locators: [{ kind: 'label', value: 'Email' }], value: 'qa@example.com', description: 'Enter email' }),
      step({ action: 'click', url: 'https://shop.example.com/login', description: 'Click "Sign in" button' }),
      step({ action: 'assert', url: 'https://shop.example.com/login', description: 'Verify the URL is /account', assertion: { kind: 'url', expected: '/account' } }),
      step({ action: 'navigate', url: 'https://shop.example.com/cart', description: 'Open cart' }),
      step({ action: 'click', url: 'https://shop.example.com/cart', description: 'Click "Checkout" button' }),
    ]
    const cases = buildTestCases(session, steps)
    expect(cases).toHaveLength(2)
    expect(cases[0].title).toBe('Checkout flow: login')
    expect(cases[0].steps[1]).toEqual({ action: 'Enter a value in "Email"', data: 'qa@example.com', expected: 'The value is accepted' })
    expect(cases[0].steps[2].expected).toBe('The URL is /account')
    expect(testCasesToCsv(cases).split('\n')[0]).toBe('ID,Title,Preconditions,Step,Action,Data,Expected')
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
