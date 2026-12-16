import { describe, expect, it } from 'vitest'
import { describeStep, locatorToCode, pickLocator } from '../src/shared/locators'
import type { Locator } from '../src/shared/types'

describe('locatorToCode', () => {
  it('renders semantic locators', () => {
    expect(locatorToCode({ kind: 'role', role: 'button', name: 'Sign in' })).toBe(`page.getByRole('button', { name: 'Sign in' })`)
    expect(locatorToCode({ kind: 'label', value: 'Email' })).toBe(`page.getByLabel('Email')`)
    expect(locatorToCode({ kind: 'testid', value: 'submit' })).toBe(`page.getByTestId('submit')`)
    expect(locatorToCode({ kind: 'css', value: '#main > a' })).toBe(`page.locator('#main > a')`)
  })

  it('escapes quotes and backslashes', () => {
    expect(locatorToCode({ kind: 'text', value: `It's a \\ test` })).toBe(`page.getByText('It\\'s a \\\\ test')`)
  })
})

describe('pickLocator', () => {
  const locs: Locator[] = [
    { kind: 'css', value: 'button.primary' },
    { kind: 'role', role: 'button', name: 'Pay' },
    { kind: 'testid', value: 'pay' },
  ]
  it('follows the preference order', () => {
    expect(pickLocator(locs, ['testid', 'role', 'css'])?.kind).toBe('testid')
    expect(pickLocator(locs, ['role', 'testid', 'css'])?.kind).toBe('role')
  })
  it('falls back to the first locator', () => {
    expect(pickLocator(locs, ['label'])?.kind).toBe('css')
  })
})

describe('describeStep', () => {
  it('hides secret values', () => {
    const text = describeStep({ action: 'fill', locators: [{ kind: 'label', value: 'Password' }], value: 'hunter2', secret: true, url: '' })
    expect(text).toBe('Enter "••••••" in "Password"')
    expect(text).not.toContain('hunter2')
  })
  it('describes assertions', () => {
    expect(describeStep({ action: 'assert', locators: [], url: '', assertion: { kind: 'url', expected: 'https://x.test/done' } })).toBe(
      'Verify the URL is https://x.test/done',
    )
  })
})
