import { beforeEach, describe, expect, it } from 'vitest'
import { buildPlan, generateScript } from '../src/shared/codegen'
import { generateCypress } from '../src/shared/codegen/cypress'
import { registerFrameworks } from '../src/shared/codegen/register'
import { generateSelenium, xq } from '../src/shared/codegen/selenium'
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
  it('quotes XPath literals with both quote kinds', () => {
    expect(xq(`it's "x"`)).toBe(`concat('it', "'", 's "x"')`)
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
  it('Cypress uses data-test selectors and Cypress.env for secrets', () => {
    const plan = buildPlan(session, loginFlow(), { locatorOrder: order, naming: 'camel', dataDriven: false })
    const { main } = generateCypress(plan, false)
    expect(main.content).toContain(`cy.get('[data-test="username"]').clear().type('standard_user')`)
    expect(main.content).toContain(`Cypress.env('TW_PASSWORD')`)
    expect(main.content).toContain(`cy.get('[data-test="cart-badge"]').should('contain.text', '1')`)
  })
  it('Selenium Java, Python and C# read secrets from the environment', () => {
    const plan = buildPlan(session, loginFlow(), { locatorOrder: order, naming: 'camel', dataDriven: false })
    expect(generateSelenium(plan, 'java').main.content).toContain('System.getenv().getOrDefault("TW_PASSWORD", "")')
    expect(generateSelenium(plan, 'python').main.content).toContain('os.environ.get("TW_PASSWORD", "")')
    const cs = generateSelenium(plan, 'csharp').main.content
    expect(cs).toContain('Environment.GetEnvironmentVariable("TW_PASSWORD")')
    expect(cs).toContain('By.CssSelector("[data-test=\\"login-button\\"]")')
  })
  it('registered frameworks produce runnable projects', () => {
    registerFrameworks()
    const settings = { ...DEFAULT_SETTINGS.script }
    expect(generateScript(session, loginFlow(), { ...settings, framework: 'cypress' }).project.map((f) => f.path)).toEqual(expect.arrayContaining(['cypress.config.js', 'package.json', 'README.md']))
    expect(generateScript(session, loginFlow(), { ...settings, framework: 'selenium-java' }).project.map((f) => f.path)).toContain('pom.xml')
    expect(generateScript(session, loginFlow(), { ...settings, framework: 'selenium-python' }).project.map((f) => f.path)).toContain('requirements.txt')
    expect(generateScript(session, loginFlow(), { ...settings, framework: 'selenium-csharp' }).project.map((f) => f.path)).toContain('Tracewise.Tests.csproj')
  })
})
