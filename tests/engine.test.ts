import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, protocol: {}, safeStorage: {} }))
vi.mock('playwright-core', () => ({ chromium: {} }))
vi.mock('../src/main/recorder/capture.js?raw', () => ({ default: '' }))

const { failureRule, flagFor, hostAllowed } = await import('../src/main/recorder/core')

describe('hostAllowed', () => {
  it('allows everything with an empty allowlist', () => {
    expect(hostAllowed('https://a.com', [])).toBe(true)
  })
  it('matches hosts and subdomains', () => {
    expect(hostAllowed('https://app.example.com/x', ['example.com'])).toBe(true)
    expect(hostAllowed('https://example.com', ['*.example.com'])).toBe(true)
    expect(hostAllowed('https://evil-example.com', ['example.com'])).toBe(false)
  })
})

describe('flagFor', () => {
  it('summarises network failures', () => {
    expect(flagFor({ kind: 'network', text: '', data: { status: 500, method: 'POST', url: 'https://x.test/api/orders?id=1' } })).toBe('HTTP 500 on POST /api/orders')
  })
})

describe('failureRule', () => {
  it('turns browser policy notices into warnings', () => {
    const e = failureRule({ kind: 'console', level: 'error', text: 'Permissions policy violation: unload is not allowed in this document.', isFailure: true })
    expect(e.level).toBe('warning')
    expect(e.isFailure).toBe(false)
  })
  it('keeps real console errors failing', () => {
    const e = failureRule({ kind: 'console', level: 'error', text: 'Uncaught TypeError: cart is undefined', isFailure: true })
    expect(e.level).toBe('error')
    expect(e.isFailure).toBe(true)
  })
  it('leaves other event kinds alone', () => {
    const e = failureRule({ kind: 'toast', level: 'error', text: 'Error message shown: "Epic sadface: Sorry, this user has been locked out."', isFailure: true })
    expect(e.isFailure).toBe(true)
  })
})
