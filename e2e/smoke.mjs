// End-to-end smoke test: launches the built app, records a real session against a
// local test page, and checks steps, failure detection, defect drafting and codegen.
// Run: npm run build && node e2e/smoke.mjs
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, chromium } from 'playwright-core'

const shots = process.env.SHOTS_DIR ?? mkdtempSync(join(tmpdir(), 'tw-shots-'))
mkdirSync(shots, { recursive: true })
const CDP = 9400 + Math.floor(Math.random() * 400)

const PAGE = `<!doctype html><html><head><title>Acme Shop</title><style>
body{font-family:system-ui;margin:40px;background:#fafafa}form{display:flex;flex-direction:column;gap:10px;width:320px}
input,button{padding:10px;font-size:15px}button{background:#222;color:#fff;border:0;border-radius:6px}
.toast{position:fixed;top:16px;right:16px;background:#c00;color:#fff;padding:12px;border-radius:8px}</style></head>
<body><h1>Sign in to Acme</h1><form onsubmit="event.preventDefault();go()">
<label for="email">Email</label><input id="email" type="email">
<label for="pw">Password</label><input id="pw" type="password">
<button type="submit">Sign in</button></form><p id="msg"></p>
<script>async function go(){const r=await fetch('/api/login',{method:'POST'});
if(!r.ok){const t=document.createElement('div');t.className='toast';t.setAttribute('role','alert');t.textContent='Login failed: server error';document.body.appendChild(t);console.error('login failed', r.status)}}</script>
</body></html>`

const server = createServer((req, res) => {
  if (req.url === '/api/login') {
    res.writeHead(500, { 'content-type': 'application/json' })
    return res.end('{"error":"boom"}')
  }
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(PAGE)
}).listen(0)
const url = `http://127.0.0.1:${server.address().port}/`

const userData = mkdtempSync(join(tmpdir(), 'tw-e2e-'))
// TRACEWISE_APP points at a packaged executable to smoke-test an installer build.
const target = process.env.TRACEWISE_APP ? { executablePath: process.env.TRACEWISE_APP, args: [] } : { args: ['.'] }
const app = await electron.launch({ ...target, env: { ...process.env, TRACEWISE_USER_DATA: userData, TRACEWISE_CDP_PORT: String(CDP) } })
app.process().stdout?.on('data', (d) => process.env.DEBUG_APP && process.stdout.write(`[app] ${d}`))
app.process().stderr?.on('data', (d) => process.env.DEBUG_APP && process.stderr.write(`[app] ${d}`))
process.on('uncaughtException', async (err) => {
  console.error(err)
  await app.close().catch(() => {})
  server.close()
  process.exit(1)
})
const win = await app.firstWindow()
await win.setViewportSize?.({ width: 1320, height: 860 }).catch(() => {})
await win.waitForSelector('text=One session. Every QA artifact.')
await win.screenshot({ path: join(shots, '01-onboarding.png') })
await win.getByRole('button', { name: 'Get started' }).click()
await win.getByRole('button', { name: 'Skip for now' }).click()
await win.getByRole('button', { name: "I'll explore first" }).click()
await win.waitForSelector('text=New session')
await win.getByLabel('Start URL').fill(url)
await win.getByLabel('Session name').fill('Login smoke test')
await win.screenshot({ path: join(shots, '02-new-session.png') })
await win.getByRole('button', { name: 'Start recording' }).click()

// Drive the recorded browser like a tester would.
let browser
for (let i = 0; i < 80 && !browser; i++) {
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`).catch(() => null)
  if (!browser) await new Promise((r) => setTimeout(r, 250))
}
if (!browser) {
  await win.screenshot({ path: join(shots, 'error-start.png') })
  throw new Error('Recorded browser did not start; see error-start.png')
}
let page
for (let i = 0; i < 120 && !page; i++) {
  page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith(url))
  if (!page) await new Promise((r) => setTimeout(r, 250))
}
if (!page) {
  console.log('contexts', browser.contexts().length, browser.contexts().map((c) => c.pages().map((p) => p.url())))
  await win.screenshot({ path: join(shots, 'error-page.png') })
  throw new Error('Recorded page not found')
}
await page.waitForLoadState()
await page.getByLabel('Email').click()
await page.getByLabel('Email').pressSequentially('qa@example.com', { delay: 20 })
await page.getByLabel('Password').click()
await page.getByLabel('Password').pressSequentially('hunter22', { delay: 20 })
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForSelector('.toast')
await new Promise((r) => setTimeout(r, 2000))

const bar = app.windows().find((w) => w.url().includes('#/recorder'))
if (bar) await bar.screenshot({ path: join(shots, '03-recorder-bar.png') })
await win.screenshot({ path: join(shots, '04-live-timeline.png') })
await browser.close().catch(() => {})

await win.evaluate(() => window.tracewise.recorder.stop())
await win.getByRole('button', { name: 'Export', exact: true }).waitFor({ timeout: 30000 })
await new Promise((r) => setTimeout(r, 800))
await win.screenshot({ path: join(shots, '05-session-review.png') })

const sessions = await win.evaluate(() => window.tracewise.sessions.list())
const bundle = await win.evaluate((id) => window.tracewise.sessions.get(id), sessions[0].id)
const steps = bundle.steps.map((s) => `${s.index + 1}. [${s.status}] ${s.description} ${s.flags.join('; ')}`)
console.log(steps.join('\n'))
const script = await win.evaluate((id) => window.tracewise.artifacts.script(id, false), sessions[0].id)
console.log(script.code)
const draft = await win.evaluate((id) => window.tracewise.artifacts.draftDefect(id, null), sessions[0].id)
console.log(JSON.stringify(draft.draft, null, 2))

await win.getByRole('tab', { name: /Script/ }).click()
await new Promise((r) => setTimeout(r, 600))
await win.screenshot({ path: join(shots, '06-script.png') })
await win.getByRole('tab', { name: /Test cases/ }).click()
await new Promise((r) => setTimeout(r, 600))
await win.screenshot({ path: join(shots, '07-test-cases.png') })

// One end-to-end test case, downloadable in every format (save dialog stubbed to the shots folder).
const tc = await win.evaluate((id) => window.tracewise.artifacts.testCases(id, false), sessions[0].id)
if (tc.cases.length !== 1) throw new Error(`Expected one end-to-end test case, got ${tc.cases.length}`)
await app.evaluate(({ dialog }, dir) => {
  dialog.showSaveDialog = async (opts) => ({ canceled: false, filePath: `${dir}/${opts.defaultPath}` })
}, shots)
for (const format of ['csv', 'xlsx', 'md', 'feature', 'json']) {
  const path = await win.evaluate(([id, cases, f]) => window.tracewise.artifacts.exportTestCases(id, cases, f), [sessions[0].id, tc.cases, format])
  if (!path || !readFileSync(path).length) throw new Error(`Test case ${format} export is empty`)
  console.log(`test cases ${format}: ${path}`)
}
await win.getByRole('button', { name: /Download/ }).click()
await new Promise((r) => setTimeout(r, 400))
await win.screenshot({ path: join(shots, '07b-test-cases-download.png') })
await win.keyboard.press('Escape')
// With a test management tool connected, the tab offers a direct push (no request is sent here).
await win.evaluate(() => window.tracewise.integrations.save('testrail', { baseUrl: 'https://example.testrail.io', user: 'qa@example.com' }, true, 'not-a-real-key'))
await win.getByRole('button', { name: 'Push to TestRail' }).click()
await win.getByRole('dialog', { name: 'Push to test management' }).waitFor()
await win.screenshot({ path: join(shots, '07c-test-cases-push.png') })
await win.keyboard.press('Escape')
await win.evaluate(() => window.tracewise.integrations.remove('testrail'))
await win.getByRole('tab', { name: /Steps/ }).click()
await win.getByRole('button', { name: 'Draft defect' }).first().click()
await win.waitForSelector('#d-title')
await new Promise((r) => setTimeout(r, 600))
await win.screenshot({ path: join(shots, '08-defect.png') })
await win.keyboard.press('Escape')

// Visual pass over the other screens, in dark mode.
await win.evaluate(() => window.tracewise.settings.update({ appearance: { theme: 'dark' } }))
await win.evaluate(() => (location.hash = '#/reports'))
await new Promise((r) => setTimeout(r, 1200))
await win.screenshot({ path: join(shots, '09-reports-dark.png') })
await win.evaluate(() => (location.hash = '#/settings/ai'))
await new Promise((r) => setTimeout(r, 800))
await win.screenshot({ path: join(shots, '10-settings-ai-dark.png') })
await win.evaluate(() => (location.hash = '#/'))
await new Promise((r) => setTimeout(r, 800))
await win.screenshot({ path: join(shots, '11-home-dark.png') })

// Help: tour, F1, guide rendering, internal links, search, palette, contextual "?".
const help = {}
const hashIs = async (h) => (await win.evaluate(() => location.hash)) === h
help.tourOffered = await win.getByText('Take a one-minute tour').isVisible()
await win.getByRole('button', { name: 'Start tour' }).click()
await win.getByRole('dialog').getByText('Record a session').waitFor()
await new Promise((r) => setTimeout(r, 500))
await win.screenshot({ path: join(shots, '12-tour.png') })
for (let i = 0; i < 7; i++) await win.keyboard.press('ArrowRight')
help.tourLastStep = await win.getByRole('dialog').getByText('8 of 8').isVisible()
await win.keyboard.press('Enter')
await new Promise((r) => setTimeout(r, 300))
help.tourSeenSaved = (await win.evaluate(() => window.tracewise.settings.get())).tourSeen === true
await win.keyboard.press('F1')
await new Promise((r) => setTimeout(r, 500))
help.f1OpensHelp = await hashIs('#/help')
await win.screenshot({ path: join(shots, '13-help-home-dark.png') })
await win.evaluate(() => (location.hash = '#/help/defects'))
await win.getByRole('heading', { name: 'Draft and file defects', level: 1 }).waitFor()
help.guideRendered = (await win.locator('.guide ol li').count()) > 3 && (await win.locator('.guide .callout.tip').count()) > 0
await win.screenshot({ path: join(shots, '14-help-guide-dark.png') })
await win.locator('.guide a', { hasText: 'Connect integrations' }).first().click()
await new Promise((r) => setTimeout(r, 300))
help.guideLink = await hashIs('#/help/integrations')
await win.locator('.guide a[href="#/settings/integrations"]').first().click()
await new Promise((r) => setTimeout(r, 300))
help.settingsLink = await hashIs('#/settings/integrations')
await win.evaluate(() => (location.hash = '#/help'))
await win.getByLabel('Search guides').fill('flaky')
help.search = (await win.getByRole('navigation', { name: 'Guides' }).locator('li button').first().innerText()).includes('Replay and self-healing')
await win.evaluate((id) => (location.hash = `#/session/${id}`), sessions[0].id)
await win.getByRole('button', { name: 'Open guide: The session workspace' }).click()
await new Promise((r) => setTimeout(r, 300))
help.contextualHelp = await hashIs('#/help/session-workspace')
await win.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K')
await win.keyboard.type('masking')
help.paletteGuides = await win.getByRole('option', { name: /Privacy and masking/ }).isVisible()
await win.keyboard.press('Escape')
await win.evaluate(() => window.tracewise.settings.update({ appearance: { theme: 'light' } }))
await win.evaluate(() => (location.hash = '#/help/recorder-bar'))
await new Promise((r) => setTimeout(r, 800))
await win.screenshot({ path: join(shots, '15-help-guide-light.png') })
console.log('help', help)

// Every feature is included: no plan prompts, no License settings, and formerly paid modules answer.
await win.evaluate(() => (location.hash = '#/suites'))
await new Promise((r) => setTimeout(r, 600))
const edition = {
  noPlanPrompt: !(await win.getByRole('button', { name: 'See plans' }).count()),
  noLicenseApi: await win.evaluate(() => !('license' in window.tracewise)),
  suitesAvailable: await win.evaluate(() => window.tracewise.suites.list().then(Array.isArray)),
}
console.log('edition', edition)

const checks = {
  'fill email recorded': bundle.steps.some((s) => s.action === 'fill' && s.value === 'qa@example.com'),
  'password kept secret': bundle.steps.some((s) => s.action === 'fill' && s.secret && !s.value) && !JSON.stringify(bundle).includes('hunter22'),
  'click uses role locator': script.code.includes(`getByRole('button', { name: 'Sign in' })`),
  'HTTP 500 flagged': bundle.events.some((e) => e.data?.status === 500 && e.isFailure),
  'error toast detected': bundle.events.some((e) => e.kind === 'toast'),
  'failed step present': bundle.steps.some((s) => s.status === 'failed'),
  'screenshots stored': bundle.steps.filter((s) => s.screenshotId).length >= 3,
  'defect drafted': draft.draft.title.length > 0 && draft.draft.stepsToReproduce.length > 0,
  'trace stored': Boolean(bundle.session.traceMediaId),
  'HAR stored': Boolean(bundle.session.harMediaId),
  ...Object.fromEntries(Object.entries(help).map(([k, v]) => [`help: ${k}`, v])),
  ...Object.fromEntries(Object.entries(edition).map(([k, v]) => [`all features: ${k}`, v])),
}
for (const [k, v] of Object.entries(checks)) console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`)
console.log(`Screenshots: ${shots}`)
await app.close()
server.close()
process.exit(Object.values(checks).every(Boolean) ? 0 : 1)
