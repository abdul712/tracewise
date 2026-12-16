import { describe, expect, it } from 'vitest'
import { consoleFails, isBrowserNotice } from '../src/shared/console'

const UNLOAD = 'Permissions policy violation: unload is not allowed in this document.'

describe('isBrowserNotice', () => {
  it('recognises browser policy, deprecation and intervention messages', () => {
    for (const text of [
      UNLOAD,
      'Potential permissions policy violation: camera is not allowed in this document.',
      "Error with Permissions-Policy header: Unrecognized feature: 'interest-cohort'.",
      "Unrecognized feature: 'browsing-topics'.",
      '[Deprecation] Listener added for a synchronous DOMNodeInserted DOM Mutation Event.',
      '[Intervention] Images loaded lazily and replaced with placeholders.',
      '[Violation] Added non-passive event listener to a scroll-blocking event.',
      'Unload event listeners are deprecated and will be removed.',
      'Third-party cookie will be blocked. Learn more in the Issues tab.',
    ]) expect(isBrowserNotice(text), text).toBe(true)
  })

  it('leaves app errors alone', () => {
    for (const text of [
      'Uncaught TypeError: Cannot read properties of undefined',
      'Failed to place order: 500',
      'Epic sadface: Sorry, this user has been locked out.',
      'Error: permissions policy violation handler crashed',
      "Refused to execute inline script because it violates the following Content Security Policy directive: \"script-src 'self'\"",
    ]) expect(isBrowserNotice(text), text).toBe(false)
  })

  it('only looks at the first line', () => {
    expect(isBrowserNotice(`Order failed\n${UNLOAD}`)).toBe(false)
  })
})

describe('consoleFails', () => {
  it('fails on real console errors', () => {
    expect(consoleFails('error', 'Uncaught TypeError: x is not a function')).toBe(true)
  })
  it('does not fail on browser notices logged at error level', () => {
    expect(consoleFails('error', UNLOAD)).toBe(false)
  })
  it('does not fail on warnings', () => {
    expect(consoleFails('warning', 'Something odd')).toBe(false)
  })
  it('honours failOnConsoleError', () => {
    expect(consoleFails('error', 'Uncaught TypeError', false)).toBe(false)
  })
})
