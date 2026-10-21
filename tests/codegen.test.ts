import { beforeEach, describe, expect, it } from 'vitest'
import { generatePlaywright } from '../src/shared/codegen'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import { resetSteps, session, step } from './fixtures'

const opts = { language: 'typescript' as const, locatorOrder: DEFAULT_SETTINGS.script.locatorOrder }

describe('generatePlaywright', () => {
  beforeEach(resetSteps)

  it('produces a runnable test with semantic locators and assertions', () => {
    const steps = [
      step({ action: 'navigate', url: 'https://shop.example.com/login' }),
      step({ action: 'fill', locators: [{ kind: 'label', value: 'Email' }], value: 'qa@example.com' }),
      step({ action: 'fill', locators: [{ kind: 'label', value: 'Password' }], secret: true }),
      step({ action: 'click', locators: [{ kind: 'css', value: 'button' }, { kind: 'role', role: 'button', name: 'Sign in' }] }),
      step({ action: 'assert', locators: [{ kind: 'text', value: 'Welcome back' }], assertion: { kind: 'text', expected: 'Welcome back' } }),
      step({ action: 'assert', locators: [], assertion: { kind: 'url', expected: 'https://shop.example.com/account' } }),
    ]
    const { code, envVars, stepLines } = generatePlaywright(session, steps, opts)
    expect(code).toContain(`import { test, expect } from '@playwright/test'`)
    expect(code).toContain(`await page.goto('https://shop.example.com/login')`)
    expect(code).toContain(`await page.getByLabel('Email').fill('qa@example.com')`)
    expect(code).toContain(`await page.getByLabel('Password').fill(process.env.TW_PASSWORD ?? '')`)
    expect(code).toContain(`await page.getByRole('button', { name: 'Sign in' }).click()`)
    expect(code).toContain(`await expect(page.getByText('Welcome back')).toContainText('Welcome back')`)
    expect(code).toContain(`await expect(page).toHaveURL('https://shop.example.com/account')`)
    expect(envVars).toEqual(['TW_PASSWORD'])
    const lines = code.split('\n')
    expect(lines[stepLines['step-3'] - 1]).toContain('Sign in')
  })

  it('adds a goto when the recording starts with an action', () => {
    const { code } = generatePlaywright(session, [step({ action: 'click', locators: [{ kind: 'text', value: 'Shop' }] })], opts)
    expect(code).toContain(`await page.goto('https://shop.example.com/')`)
  })

  it('makes env var names unique', () => {
    const steps = [
      step({ action: 'fill', locators: [{ kind: 'label', value: 'PIN' }], secret: true }),
      step({ action: 'fill', locators: [{ kind: 'label', value: 'PIN' }], secret: true }),
    ]
    expect(generatePlaywright(session, steps, opts).envVars).toEqual(['TW_PIN', 'TW_PIN_2'])
  })

  it('emits CommonJS for JavaScript output', () => {
    const { code } = generatePlaywright(session, [], { ...opts, language: 'javascript' })
    expect(code.startsWith(`const { test, expect } = require('@playwright/test')`)).toBe(true)
  })
})
