import { beforeEach, describe, expect, it } from 'vitest'
import { buildPlan, FrameworkUnavailableError, generateScript } from '../src/shared/codegen'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { Step } from '../src/shared/types'
import { resetSteps, session, step } from './fixtures'

const order = DEFAULT_SETTINGS.script.locatorOrder
const tid = (value: string) => ({ kind: 'testid' as const, value, attribute: 'data-test' })

function loginFlow(): Step[] {
  return [
    step({ action: 'navigate', url: 'https://shop.example.com/' }),
    step({ action: 'fill', locators: [tid('username'), { kind: 'label', value: 'Username' }], value: 'standard_user' }),
    step({ action: 'fill', locators: [tid('password')], secret: true }),
    step({ action: 'click', locators: [tid('login-button'), { kind: 'role', role: 'button', name: 'Login' }] }),
    step({ action: 'click', url: 'https://shop.example.com/inventory.html', locators: [tid('add-to-cart')] }),
    step({ action: 'assert', url: 'https://shop.example.com/inventory.html', locators: [tid('cart-badge')], assertion: { kind: 'text', expected: '1' } }),
  ]
}

describe('plan', () => {
  beforeEach(resetSteps)
  it('detects the login and where to continue after it', () => {
    const plan = buildPlan(session, loginFlow(), { locatorOrder: order, naming: 'camel', dataDriven: false })
    expect(plan.login?.afterUrl).toBe('https://shop.example.com/inventory.html')
    expect(plan.testIdAttribute).toBe('data-test')
    expect(plan.envVars).toEqual(['TW_PASSWORD'])
  })
  it('moves typed values into a data row', () => {
    const plan = buildPlan(session, loginFlow(), { locatorOrder: order, naming: 'snake', dataDriven: true })
    expect(plan.data).toEqual({ username: 'standard_user' })
  })
})

describe('generators', () => {
  beforeEach(resetSteps)
  it('Playwright project: page objects, auth setup, config with testIdAttribute, CI', () => {
    const out = generateScript(session, loginFlow(), { ...DEFAULT_SETTINGS.script, pageObjects: true, reuseLogin: true })
    const paths = out.project.map((f) => f.path)
    expect(paths).toEqual(expect.arrayContaining(['tests/auth.setup.ts', 'playwright.config.ts', 'pages/InventoryPage.ts', '.github/workflows/tests.yml', 'Jenkinsfile', '.env.example']))
    expect(out.project.find((f) => f.path === 'playwright.config.ts')!.content).toContain("testIdAttribute: 'data-test'")
    expect(out.main.content).toContain("test.use({ storageState: '.auth/user.json' })")
    expect(out.main.content).toContain('inventoryPage.')
    expect(out.project.find((f) => f.path === 'tests/auth.setup.ts')!.content).toContain("fill(process.env.TW_PASSWORD ?? '')")
  })
  it('refuses a framework that has no registered generator', () => {
    expect(() => generateScript(session, loginFlow(), { ...DEFAULT_SETTINGS.script, framework: 'cypress' })).toThrow(FrameworkUnavailableError)
    expect(() => generateScript(session, loginFlow(), { ...DEFAULT_SETTINGS.script, framework: 'selenium-java' })).toThrow(/No code generator is registered/)
  })
})
