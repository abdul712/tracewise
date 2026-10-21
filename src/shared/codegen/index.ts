import type { Locator, Session, Step } from '../types'
import { buildPlan } from './plan'
import { generatePlaywrightFiles } from './playwright'

export { buildPlan, envVarName, ident, slugify, detectLogin, type Plan, type Op } from './plan'
export { generatePlaywrightFiles, playwrightLocator, type GeneratedFile } from './playwright'
export { generateScript, generateSuiteProject, registerGenerator, FrameworkUnavailableError, type FrameworkGenerator, type ProjectOutput, type ScriptOutput, type ScriptSettings } from './project'

export interface CodegenOptions {
  language: 'typescript' | 'javascript'
  locatorOrder: Locator['kind'][]
}

export interface CodegenResult {
  code: string
  stepLines: Record<string, number>
  envVars: string[]
}

/** One self-contained Playwright spec (no page objects, data files or login setup). */
export function generatePlaywright(session: Pick<Session, 'title' | 'startUrl'>, steps: Step[], opts: CodegenOptions): CodegenResult {
  const plan = buildPlan(session, steps, { locatorOrder: opts.locatorOrder, naming: 'camel', dataDriven: false })
  const out = generatePlaywrightFiles(plan, {
    language: opts.language,
    locatorOrder: opts.locatorOrder,
    pageObjects: false,
    dataDriven: false,
    reuseLogin: false,
    naming: 'camel',
    folders: { tests: 'tests', pages: 'pages', data: 'data' },
  })
  return { code: out.main.content, stepLines: out.stepLines, envVars: plan.envVars }
}
