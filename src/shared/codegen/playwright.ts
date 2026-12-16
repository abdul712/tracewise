import { commentText, cssAttr, locatorToCode, pickLocator, q } from '../locators'
import type { Locator } from '../types'
import { ident, type Naming, type Op, type Plan, type Target, type Value } from './plan'

export interface GeneratedFile {
  path: string
  content: string
}

export interface PlaywrightOptions {
  language: 'typescript' | 'javascript'
  locatorOrder: Locator['kind'][]
  pageObjects: boolean
  dataDriven: boolean
  reuseLogin: boolean
  naming: Naming
  folders: { tests: string; pages: string; data: string }
}

/** Playwright code for a target; test ids on non-default attributes use a CSS selector unless the config sets testIdAttribute. */
export function playwrightLocator(t: Target, order: Locator['kind'][], testIdAttribute: string | null, root = 'page'): string {
  const usable = t.locators.filter((l) => l.kind !== 'screen' && l.kind !== 'xpath')
  const l = pickLocator(usable, order)
  if (!l) return `${root}.locator('body')`
  if (l.kind === 'testid' && (l.attribute ?? 'data-testid') !== (testIdAttribute ?? 'data-testid')) {
    return `${root}.locator(${q(`[${l.attribute}="${cssAttr(l.value)}"]`)})`
  }
  return locatorToCode(l, root)
}

function valueCode(v: Value, row = 'row'): string {
  if (v.kind === 'env') return `process.env.${v.name} ?? ''`
  if (v.kind === 'data') return `${row}.${v.key}`
  return q(v.value)
}

interface Emit {
  line(text: string, stepId?: string): void
}

/** Render ops as Playwright statements; `loc` maps a target to its expression (page object member or inline locator). */
function emitOps(ops: Op[], loc: (t: Target) => string, out: Emit, indent: string) {
  for (const op of ops) {
    const id = 'stepId' in op ? op.stepId : undefined
    switch (op.kind) {
      case 'goto':
        out.line(`${indent}await page.goto(${q(op.url)})`, id)
        break
      case 'click':
      case 'dblclick':
      case 'check':
      case 'uncheck':
        out.line(`${indent}await ${loc(op.target)}.${op.kind}()`, id)
        break
      case 'fill':
        out.line(`${indent}await ${loc(op.target)}.fill(${valueCode(op.value)})`, id)
        break
      case 'select':
        out.line(`${indent}await ${loc(op.target)}.selectOption(${valueCode(op.value)})`, id)
        break
      case 'press':
        out.line(op.target ? `${indent}await ${loc(op.target)}.press(${q(op.key)})` : `${indent}await page.keyboard.press(${q(op.key)})`, id)
        break
      case 'upload':
        out.line(`${indent}// Add a fixture file for this upload:`, id)
        out.line(`${indent}await ${loc(op.target)}.setInputFiles(${q(`fixtures/${op.file.split(',')[0].trim()}`)})`, id)
        break
      case 'expectVisible':
        out.line(`${indent}await expect(${loc(op.target)}).toBeVisible()`, id)
        break
      case 'expectText':
        out.line(`${indent}await expect(${loc(op.target)}).toContainText(${q(op.expected)})`, id)
        break
      case 'expectValue':
        out.line(`${indent}await expect(${loc(op.target)}).toHaveValue(${q(op.expected)})`, id)
        break
      case 'expectUrl':
        out.line(`${indent}await expect(page).toHaveURL(${q(op.url)})`, id)
        break
      case 'comment':
        out.line(`${indent}// ${commentText(op.text)}`, id)
        break
    }
  }
}

function collector() {
  const lines: string[] = []
  const stepLines: Record<string, number> = {}
  return {
    lines,
    stepLines,
    line(text: string, stepId?: string) {
      lines.push(text)
      if (stepId && stepLines[stepId] === undefined) stepLines[stepId] = lines.length
    },
  }
}

export interface PlaywrightResult {
  files: GeneratedFile[]
  /** The main spec: shown in Script studio, with its step → line map. */
  main: GeneratedFile
  stepLines: Record<string, number>
}

/** Page object classes, one per page, with a locator member per element the test touches. */
function pageObjects(plan: Plan, opts: PlaywrightOptions) {
  const ts = opts.language === 'typescript'
  const pages = new Map<string, { className: string; members: Map<string, string>; byTarget: Map<string, string> }>()
  const memberFor = (t: Target): string => {
    const className = ident(`${t.page} page`, 'pascal')
    let p = pages.get(className)
    if (!p) {
      p = { className, members: new Map(), byTarget: new Map() }
      pages.set(className, p)
    }
    const code = playwrightLocator(t, opts.locatorOrder, plan.testIdAttribute, 'page')
    const existing = p.byTarget.get(code)
    if (existing) return `${ident(className, 'camel')}.${existing}`
    let name = ident(t.name, opts.naming === 'snake' ? 'snake' : 'camel')
    let n = 2
    while (p.members.has(name)) name = `${ident(t.name, 'camel')}${n++}`
    p.members.set(name, code)
    p.byTarget.set(code, name)
    return `${ident(className, 'camel')}.${name}`
  }
  const files = () =>
    [...pages.values()].map(({ className, members }) => {
      const body = ts
        ? [
            `import type { Locator, Page } from '@playwright/test'`,
            '',
            `export class ${className} {`,
            `  readonly page: Page`,
            ...[...members.keys()].map((m) => `  readonly ${m}: Locator`),
            '',
            `  constructor(page: Page) {`,
            `    this.page = page`,
            ...[...members.entries()].map(([m, code]) => `    this.${m} = ${code.replace(/^page\./, 'page.')}`),
            `  }`,
            `}`,
            '',
          ]
        : [
            `exports.${className} = class ${className} {`,
            `  constructor(page) {`,
            `    this.page = page`,
            ...[...members.entries()].map(([m, code]) => `    this.${m} = ${code}`),
            `  }`,
            `}`,
            '',
          ]
      return { path: `${opts.folders.pages}/${className}.${ts ? 'ts' : 'js'}`, content: body.join('\n'), className }
    })
  return { memberFor, files, pages }
}

/**
 * Generate Playwright Test output. With no options this is one self-contained spec;
 * with page objects, data-driven rows or reused login it becomes a small project.
 */
export function generatePlaywrightFiles(plan: Plan, opts: PlaywrightOptions): PlaywrightResult {
  const ts = opts.language === 'typescript'
  const ext = ts ? 'ts' : 'js'
  const files: GeneratedFile[] = []
  const po = opts.pageObjects ? pageObjects(plan, opts) : null
  const loc = (t: Target) => (po ? po.memberFor(t) : playwrightLocator(t, opts.locatorOrder, plan.testIdAttribute))
  const login = opts.reuseLogin ? plan.login : null
  const bodyOps = login ? [{ kind: 'goto', url: login.afterUrl } as Op, ...plan.ops.slice(login.ops.length).filter((o, i) => !(i === 0 && o.kind === 'goto'))] : plan.ops
  const dataDriven = opts.dataDriven && Object.keys(plan.data).length > 0
  const specDir = opts.folders.tests
  const rel = (to: string) => {
    const depth = specDir.split('/').filter(Boolean).length
    return `${'../'.repeat(depth) || './'}${to}`
  }

  // Login setup project (storage state is reused by every test).
  if (login) {
    const c = collector()
    c.line(ts ? `import { test as setup, expect } from '@playwright/test'` : `const { test: setup, expect } = require('@playwright/test')`)
    c.line('')
    c.line(`const authFile = '.auth/user.json'`)
    c.line('')
    c.line(`setup('log in', async ({ page }) => {`)
    emitOps(login.ops, (t) => playwrightLocator(t, opts.locatorOrder, plan.testIdAttribute), c, '  ')
    c.line(`  await expect(page).not.toHaveURL(${q(login.loginUrl)})`)
    c.line(`  await page.context().storageState({ path: authFile })`)
    c.line(`})`)
    c.line('')
    files.push({ path: `${specDir}/auth.setup.${ext}`, content: c.lines.join('\n') })
  }

  const c = collector()
  const imports: string[] = [ts ? `import { test, expect } from '@playwright/test'` : `const { test, expect } = require('@playwright/test')`]
  // Placeholder for page-object imports, filled once members are known.
  const importLine = c.lines.length
  c.line(imports[0])
  if (dataDriven) c.line(ts ? `import rows from '${rel(`${opts.folders.data}/${plan.slug}.json`)}'` : `const rows = require('${rel(`${opts.folders.data}/${plan.slug}.json`)}')`)
  c.line('')
  c.line(`// Generated by Tracewise from session "${commentText(plan.title)}". Review before committing.`)
  if (plan.testIdAttribute && plan.testIdAttribute !== 'data-testid' && !opts.pageObjects && !login) c.line(`test.use({ testIdAttribute: ${q(plan.testIdAttribute)} })`)
  if (login) c.line(`test.use({ storageState: '.auth/user.json' })`)
  c.line('')
  const indent = dataDriven ? '    ' : '  '
  if (dataDriven) {
    c.line(`for (const [i, row] of rows.entries()) {`)
    c.line(`  test(\`${plan.title.replace(/[`$\\]/g, '')} #\${i + 1}\`, async ({ page }) => {`)
  } else {
    c.line(`test(${q(plan.title)}, async ({ page }) => {`)
  }
  const usesStart = c.lines.length
  emitOps(bodyOps, loc, c, indent)
  if (po) {
    const decl = [...po.pages.values()].map((p) => `${indent}const ${ident(p.className, 'camel')} = new ${p.className}(page)`)
    c.lines.splice(usesStart, 0, ...decl)
    for (const k of Object.keys(c.stepLines)) if (c.stepLines[k] > usesStart) c.stepLines[k] += decl.length
  }
  c.line(dataDriven ? '  })' : '})')
  if (dataDriven) c.line('}')
  if (plan.envVars.length) {
    c.line('')
    c.line(`// Set these environment variables before running: ${plan.envVars.join(', ')}`)
  }
  c.line('')

  if (po) {
    const pf = po.files()
    const importsPo = pf.map((f) =>
      ts ? `import { ${f.className} } from '${rel(f.path.replace(/\.ts$/, ''))}'` : `const { ${f.className} } = require('${rel(f.path.replace(/\.js$/, ''))}')`,
    )
    c.lines.splice(importLine + 1, 0, ...importsPo)
    for (const k of Object.keys(c.stepLines)) c.stepLines[k] += importsPo.length
    for (const f of pf) files.push({ path: f.path, content: f.content })
  }
  if (dataDriven) files.push({ path: `${opts.folders.data}/${plan.slug}.json`, content: JSON.stringify([plan.data], null, 2) + '\n' })

  const main = { path: `${specDir}/${plan.slug}.spec.${ext}`, content: c.lines.join('\n') }
  files.unshift(main)
  return { files, main, stepLines: c.stepLines }
}
