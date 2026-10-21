import type { ScriptFramework, Settings } from '../types'
import { buildPlan, type Plan } from './plan'
import { generatePlaywrightFiles, type GeneratedFile } from './playwright'
import type { Session, Step } from '../types'

export interface ScriptOutput {
  framework: ScriptFramework
  /** The file shown in Script studio. */
  main: GeneratedFile
  stepLines: Record<string, number>
  envVars: string[]
  /** Test files only (no scaffolding). */
  files: GeneratedFile[]
}

export interface ProjectOutput extends ScriptOutput {
  /** Complete, runnable project: tests, config, CI, README. */
  project: GeneratedFile[]
}

export type ScriptSettings = Settings['script']

/** A test framework other than Playwright. Cypress and Selenium are registered by the Pro build. */
export interface FrameworkGenerator {
  generate(plan: Plan, s: ScriptSettings): { files: GeneratedFile[]; main: GeneratedFile; stepLines: Record<string, number> }
  /** Config, dependency and README files around the tests (CI files are added by the core). */
  scaffold(plan: Plan, s: ScriptSettings, ctx: { baseURL: string; readme(run: string, install: string): GeneratedFile }): GeneratedFile[]
}

const generators = new Map<ScriptFramework, FrameworkGenerator>()

export function registerGenerator(fw: ScriptFramework, g: FrameworkGenerator) {
  generators.set(fw, g)
}

export class FrameworkUnavailableError extends Error {
  constructor(fw: ScriptFramework) {
    super(`${fw.startsWith('selenium') ? 'Selenium' : 'Cypress'} export is part of Tracewise Pro. This build generates Playwright tests.`)
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

const env = (vars: string[], fmt: (v: string) => string) => vars.map(fmt).join('\n')

function ciFiles(fw: ScriptFramework, vars: string[]): GeneratedFile[] {
  const secretsGh = vars.map((v) => `          ${v}: \${{ secrets.${v} }}`).join('\n')
  const secretsAz = vars.map((v) => `      ${v}: $(${v})`).join('\n')
  const node = fw === 'playwright-ts' || fw === 'playwright-js' || fw === 'cypress'
  const install =
    fw === 'cypress'
      ? 'npm ci'
      : node
        ? 'npm ci && npx playwright install --with-deps chromium'
        : fw === 'selenium-python'
          ? 'pip install -r requirements.txt'
          : fw === 'selenium-java'
            ? 'mvn -B -q dependency:resolve'
            : 'dotnet restore'
  const run = fw === 'cypress' ? 'npx cypress run' : node ? 'npx playwright test' : fw === 'selenium-python' ? 'pytest' : fw === 'selenium-java' ? 'mvn -B test' : 'dotnet test'
  const image = node ? (fw === 'cypress' ? 'cypress/browsers:latest' : 'mcr.microsoft.com/playwright:v1.63.0-noble') : fw === 'selenium-python' ? 'python:3.12' : fw === 'selenium-java' ? 'maven:3-eclipse-temurin-21' : 'mcr.microsoft.com/dotnet/sdk:8.0'
  const setup = node
    ? `      - uses: actions/setup-node@v4\n        with:\n          node-version: 22`
    : fw === 'selenium-python'
      ? `      - uses: actions/setup-python@v5\n        with:\n          python-version: '3.12'`
      : fw === 'selenium-java'
        ? `      - uses: actions/setup-java@v4\n        with:\n          distribution: temurin\n          java-version: '21'`
        : `      - uses: actions/setup-dotnet@v4\n        with:\n          dotnet-version: '8.0.x'`
  const report = fw === 'cypress' ? 'cypress/screenshots' : node ? 'playwright-report' : fw === 'selenium-java' ? 'target/surefire-reports' : 'TestResults'
  return [
    {
      path: '.github/workflows/tests.yml',
      content: `name: UI tests

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
${setup}
      - run: ${install}
      - run: ${run}${vars.length ? `\n        env:\n${secretsGh}` : ''}
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: test-report
          path: ${report}
`,
    },
    {
      path: '.gitlab-ci.yml',
      content: `ui-tests:
  image: ${image}
  script:
    - ${install}
    - ${run}
  artifacts:
    when: always
    paths:
      - ${report}
# Add ${vars.join(', ') || 'secrets'} as masked CI/CD variables.
`,
    },
    {
      path: 'bitbucket-pipelines.yml',
      content: `image: ${image}

pipelines:
  default:
    - step:
        name: UI tests
        script:
          - ${install}
          - ${run}
        artifacts:
          - ${report}/**
# Add ${vars.join(', ') || 'secrets'} as secured repository variables.
`,
    },
    {
      path: 'Jenkinsfile',
      content: `pipeline {
  agent { docker { image '${image}' } }
  environment {
${vars.map((v) => `    ${v} = credentials('${v.toLowerCase().replace(/_/g, '-')}')`).join('\n') || '    CI = "true"'}
  }
  stages {
    stage('Install') { steps { sh '${install}' } }
    stage('Test') { steps { sh '${run}' } }
  }
  post {
    always { archiveArtifacts artifacts: '${report}/**', allowEmptyArchive: true }
  }
}
`,
    },
    {
      path: 'azure-pipelines.yml',
      content: `trigger:
  - main

pool:
  vmImage: ubuntu-latest

container: ${image}

steps:
  - script: ${install}
    displayName: Install
  - script: ${run}
    displayName: Run UI tests${vars.length ? `\n    env:\n${secretsAz}` : ''}
`,
    },
  ]
}

function scaffold(fw: ScriptFramework, plan: Plan, s: ScriptSettings): GeneratedFile[] {
  const vars = plan.envVars
  const files: GeneratedFile[] = []
  const baseURL = originOf(plan.startUrl)
  const readme = (run: string, install: string) => ({
    path: 'README.md',
    content: `# ${plan.title}\n\nGenerated by [Tracewise](https://github.com/abdul712/tracewise) from a recorded manual test session.\n\n## Run\n\n\`\`\`bash\n${install}\n${vars.length ? `cp .env.example .env   # then fill in the values\n` : ''}${run}\n\`\`\`\n${vars.length ? `\nSecrets are read from environment variables: ${vars.map((v) => `\`${v}\``).join(', ')}.\n` : ''}\nCI templates for GitHub Actions, GitLab, Bitbucket Pipelines, Jenkins and Azure Pipelines are included.\n`,
  })
  if (vars.length) files.push({ path: '.env.example', content: env(vars, (v) => `${v}=`) + '\n' })
  if (fw === 'playwright-ts' || fw === 'playwright-js') {
    const ts = fw === 'playwright-ts'
    const login = s.reuseLogin && plan.login
    files.push({
      path: 'package.json',
      content: JSON.stringify(
        { name: plan.slug, private: true, scripts: { test: 'playwright test', report: 'playwright show-report' }, devDependencies: { '@playwright/test': '^1.63.0', ...(ts ? { '@types/node': '^22.0.0' } : {}), dotenv: '^16.4.0' } },
        null,
        2,
      ) + '\n',
    })
    files.push({
      path: `playwright.config.${ts ? 'ts' : 'js'}`,
      content: `${ts ? `import { defineConfig, devices } from '@playwright/test'\nimport 'dotenv/config'` : `const { defineConfig, devices } = require('@playwright/test')\nrequire('dotenv').config()`}

${ts ? 'export default' : 'module.exports ='} defineConfig({
  testDir: './${s.folders.tests}',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: '${baseURL}',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',${plan.testIdAttribute && plan.testIdAttribute !== 'data-testid' ? `\n    testIdAttribute: '${plan.testIdAttribute}',` : ''}
  },
  projects: [${login ? `\n    { name: 'setup', testMatch: /auth\\.setup\\.[jt]s/ },` : ''}
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },${login ? `\n      dependencies: ['setup'],` : ''}
    },
  ],
})
`,
    })
    files.push({ path: '.gitignore', content: 'node_modules/\ntest-results/\nplaywright-report/\n.auth/\n.env\n' })
    if (ts) files.push({ path: 'tsconfig.json', content: JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'commonjs', strict: true, esModuleInterop: true, resolveJsonModule: true, skipLibCheck: true } }, null, 2) + '\n' })
    files.push(readme('npx playwright test', 'npm install\nnpx playwright install chromium'))
  } else {
    const g = generators.get(fw)
    if (!g) throw new FrameworkUnavailableError(fw)
    files.push(...g.scaffold(plan, s, { baseURL, readme }))
  }
  return [...files, ...ciFiles(fw, vars)]
}

/** Generate tests in the configured framework, plus a full runnable project around them. */
export function generateScript(session: Pick<Session, 'title' | 'startUrl'>, steps: Step[], s: ScriptSettings): ProjectOutput {
  const fw = s.framework
  const plan = buildPlan(session, steps, { locatorOrder: s.locatorOrder, naming: s.naming, dataDriven: s.dataDriven && fw !== 'selenium-java' && fw !== 'selenium-csharp' })
  let out: { files: GeneratedFile[]; main: GeneratedFile; stepLines: Record<string, number> }
  if (fw === 'playwright-ts' || fw === 'playwright-js') {
    out = generatePlaywrightFiles(plan, {
      language: fw === 'playwright-ts' ? 'typescript' : 'javascript',
      locatorOrder: s.locatorOrder,
      pageObjects: s.pageObjects,
      dataDriven: s.dataDriven,
      reuseLogin: s.reuseLogin,
      naming: s.naming,
      folders: s.folders,
    })
  } else {
    const g = generators.get(fw)
    if (!g) throw new FrameworkUnavailableError(fw)
    out = g.generate(plan, s)
  }
  return { framework: fw, main: out.main, stepLines: out.stepLines, envVars: plan.envVars, files: out.files, project: [...out.files, ...scaffold(fw, plan, s)] }
}

/** Merge several sessions' tests into one project (regression suites, multi-session PRs). */
export function generateSuiteProject(items: { session: Pick<Session, 'title' | 'startUrl'>; steps: Step[] }[], s: ScriptSettings): GeneratedFile[] {
  const byPath = new Map<string, GeneratedFile>()
  let scaffoldDone = false
  for (const it of items) {
    const out = generateScript(it.session, it.steps, s)
    const files = scaffoldDone ? out.files : out.project
    scaffoldDone = true
    for (const f of files) {
      if (byPath.has(f.path) && f.path === '.env.example') {
        const merged = new Set([...byPath.get(f.path)!.content.split('\n'), ...f.content.split('\n')].filter(Boolean))
        byPath.set(f.path, { path: f.path, content: [...merged].join('\n') + '\n' })
      } else if (!byPath.has(f.path)) byPath.set(f.path, f)
    }
  }
  return [...byPath.values()]
}
