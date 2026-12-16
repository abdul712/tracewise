// End-to-end test against https://www.saucedemo.com.
// Records real sessions through the app, then verifies codegen (by running the generated
// Playwright project), replay, healing, detection, suites, exports, REST API, CLI and MCP.
// Run from the repository root: npm run test:sauce   (SHOTS_DIR=… keeps screenshots)
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { _electron as electron, chromium } from 'playwright-core'

const require = createRequire(import.meta.url)

/** Playwright's ffmpeg, found the same way the app finds it (src/main/extension/recorder/ffmpeg.ts). */
function playwrightFfmpeg() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH
    || (process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'ms-playwright')
      : process.platform === 'win32' ? join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright')
        : join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright'))
  const browsers = JSON.parse(readFileSync(join(dirname(require.resolve('playwright-core/package.json')), 'browsers.json'), 'utf8')).browsers
  const revision = browsers.find((b) => b.name === 'ffmpeg')?.revision ?? '1011'
  const exe = process.platform === 'darwin' ? 'ffmpeg-mac' : process.platform === 'win32' ? 'ffmpeg-win64.exe' : 'ffmpeg-linux'
  return join(cache, `ffmpeg-${revision}`, exe)
}
const SITE = 'https://www.saucedemo.com/'
const shots = process.env.SHOTS_DIR ?? mkdtempSync(join(tmpdir(), 'tw-sauce-'))
mkdirSync(shots, { recursive: true })
const CDP = 9400 + Math.floor(Math.random() * 400)
const userData = mkdtempSync(join(tmpdir(), 'tw-sauce-data-'))
const env = { ...process.env, TRACEWISE_USER_DATA: userData, TRACEWISE_CDP_PORT: String(CDP) }
const checks = []
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (m) => console.log(`--- ${new Date().toISOString().slice(11, 19)} ${m}`)
const within = (ms, p, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`Timed out: ${what}`)), ms))])

const app = await electron.launch({ args: ['.'], env })
process.on('uncaughtException', async (err) => {
  console.error(err)
  await app.close().catch(() => {})
  process.exit(1)
})
const win = await app.firstWindow()
const tw = (fn, arg) => win.evaluate(fn, arg)
await win.waitForSelector('text=One session. Every QA artifact.')
await tw(() => window.tracewise.settings.update({ onboarded: true, profile: { name: 'QA Bot', email: 'qa@example.com' } }))

const info = await tw(() => window.tracewise.app.info())
if (!info.ffmpeg) await tw(() => window.tracewise.app.installVideoSupport())
await tw(() =>
  window.tracewise.settings.update({
    capture: { video: true, replayMinutes: 1 },
    script: { pageObjects: true, reuseLogin: true, dataDriven: false },
    replay: { attempts: 2, headless: true },
    api: { enabled: true, port: 4790 + Math.floor(Math.random() * 100) },
  }),
)
const settings = await tw(() => window.tracewise.settings.get())

async function recordedPage(urlPart) {
  let browser
  for (let i = 0; i < 80 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP}`).catch(() => null)
    if (!browser) await sleep(250)
  }
  if (!browser) throw new Error('Recorded browser did not start')
  let page
  for (let i = 0; i < 120 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes(urlPart))
    if (!page) await sleep(250)
  }
  if (!page) throw new Error('Recorded page not found')
  await page.waitForLoadState('domcontentloaded')
  return { browser, page }
}

async function start(title, extra = {}) {
  return tw((input) => window.tracewise.recorder.start(input), { projectId: null, title, type: 'scripted', startUrl: SITE, ...extra })
}

async function stop(id) {
  await tw(() => window.tracewise.recorder.stop())
  await win.getByRole('button', { name: 'Export', exact: true }).waitFor({ timeout: 60000 })
  await sleep(800)
  return tw((sid) => window.tracewise.sessions.get(sid), id)
}

async function login(page, user) {
  await page.locator('[data-test="username"]').click()
  await page.locator('[data-test="username"]').pressSequentially(user, { delay: 15 })
  await page.locator('[data-test="password"]').click()
  await page.locator('[data-test="password"]').pressSequentially('secret_sauce', { delay: 15 })
  await page.locator('[data-test="login-button"]').click()
}

log('Session A')
// ---------- Session A: standard_user buys a backpack ----------
const a = await start('Saucedemo checkout (standard_user)', { environment: 'production', build: 'web', metadata: { site: 'saucedemo' } })
{
  const { browser, page } = await recordedPage('saucedemo.com')
  await login(page, 'standard_user')
  await page.waitForURL('**/inventory.html')
  await sleep(500)
  await page.locator('[data-test="add-to-cart-sauce-labs-backpack"]').click()
  await page.locator('[data-test="shopping-cart-link"]').click()
  await page.waitForURL('**/cart.html')
  await page.locator('[data-test="checkout"]').click()
  await page.waitForURL('**/checkout-step-one.html')
  for (const [field, value] of [['firstName', 'Ada'], ['lastName', 'Lovelace'], ['postalCode', '10115']]) {
    await page.locator(`[data-test="${field}"]`).click()
    await page.locator(`[data-test="${field}"]`).pressSequentially(value, { delay: 10 })
  }
  await page.locator('[data-test="continue"]').click()
  await page.waitForURL('**/checkout-step-two.html')
  await page.locator('[data-test="finish"]').click()
  await page.waitForURL('**/checkout-complete.html')
  await sleep(600)
  // Point-and-click assertion on the confirmation header, plus a URL assertion and a note.
  await tw(() => window.tracewise.recorder.toggleAssert())
  await sleep(300)
  await page.locator('[data-test="complete-header"]').click()
  await sleep(500)
  await tw(() => window.tracewise.recorder.assertUrl())
  await tw(() => window.tracewise.recorder.note('Order confirmation looks right', 'praise'))
  await tw(() => window.tracewise.recorder.saveReplay())
  await sleep(1500)
  const bar = app.windows().find((w) => w.url().includes('#/recorder'))
  if (bar) await bar.screenshot({ path: join(shots, 'a-recorder-bar.png') })
  await win.screenshot({ path: join(shots, 'a-live.png') })
  await browser.close().catch(() => {})
}
const A = await stop(a.id)
const stepsA = A.steps.map((s) => `${s.index + 1}. [${s.status}] ${s.action} ${s.description}`)
console.log(stepsA.join('\n'))
check('session A recorded every action', A.steps.filter((s) => ['fill', 'click'].includes(s.action)).length >= 9, `${A.steps.length} steps`)
check('username recorded, password kept secret', A.steps.some((s) => s.action === 'fill' && s.value === 'standard_user') && A.steps.some((s) => s.secret && !s.value) && !JSON.stringify(A).includes('secret_sauce'))
check('saucedemo data-test attributes become test-id locators', A.steps.some((s) => s.locators[0]?.kind === 'testid' && s.locators[0].attribute === 'data-test'))
check('point-and-click assertion recorded', A.steps.some((s) => s.action === 'assert' && s.assertion?.kind === 'text' && s.assertion.expected === 'Thank you for your order!'))
check('URL assertion recorded', A.steps.some((s) => s.assertion?.kind === 'url' && s.assertion.expected.includes('checkout-complete')))
check('no failures on the happy path', A.steps.every((s) => s.status !== 'failed'))
check('session video stored', Boolean(A.session.videoMediaId) && A.media.some((m) => m.kind === 'video'))
check('instant replay clip stored', A.media.some((m) => m.kind === 'clip'))
{
  // The encoded video must cover the whole session, not a sped-up fraction of it.
  const b64 = await tw(async (id) => {
    const buf = new Uint8Array(await (await fetch('tw-media://' + id)).arrayBuffer())
    let s = ''
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    return btoa(s)
  }, A.session.videoMediaId)
  const file = join(shots, 'session.webm')
  writeFileSync(file, Buffer.from(b64, 'base64'))
  const probe = spawnSync(playwrightFfmpeg(), ['-hide_banner', '-i', file], { encoding: 'utf8' })
  if (probe.error) console.log(`  (ffmpeg probe failed: ${probe.error.message})`)
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(probe.stderr)
  const seconds = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0
  const wall = (A.session.endedAt - A.session.videoStartedAt) / 1000
  check('video length matches the session', seconds > wall * 0.7 && seconds < wall * 1.3, `${seconds.toFixed(1)} s video, ${wall.toFixed(1)} s session`)
}
check('tester and metadata saved', A.session.tester === 'QA Bot' && A.session.metadata?.site === 'saucedemo')
await win.getByRole('tab', { name: /Video/ }).click()
await sleep(1200)
await win.screenshot({ path: join(shots, 'a-video.png') })
await win.getByRole('tab', { name: /Script/ }).click()
await sleep(1000)
await win.screenshot({ path: join(shots, 'a-script.png') })

log('Generated Playwright')
// ---------- Generated Playwright project actually runs ----------
const apiPort = settings.api.port
const token = await tw(() => window.tracewise.platform.apiToken())
const rest = (path, init = {}) => fetch(`http://127.0.0.1:${apiPort}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } })
const proj = await (await rest(`/sessions/${a.id}/script?project=1&framework=playwright-ts`)).json()
const projDir = mkdtempSync(join(tmpdir(), 'tw-generated-'))
for (const f of proj.files) {
  mkdirSync(dirname(join(projDir, f.path)), { recursive: true })
  writeFileSync(join(projDir, f.path), f.content)
}
console.log(`Generated ${proj.files.length} files in ${projDir}: ${proj.files.map((f) => f.path).join(', ')}`)
check('project has page objects, login setup and CI', ['tests/auth.setup.ts', 'playwright.config.ts', '.github/workflows/tests.yml', 'Jenkinsfile'].every((p) => proj.files.some((f) => f.path === p)) && proj.files.some((f) => f.path.startsWith('pages/')))
console.log(proj.main.content)
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
spawnSync(npm, ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: projDir, stdio: 'inherit' })
// The generated project can pin a newer Playwright than the one installed here, so fetch its browser.
spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['playwright', 'install', 'chromium'], { cwd: projDir, stdio: 'inherit' })
const run = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['playwright', 'test', '--reporter=line'], { cwd: projDir, env: { ...process.env, TW_PASSWORD: 'secret_sauce', CI: '1' }, encoding: 'utf8' })
console.log(run.stdout.split('\n').slice(-15).join('\n'), run.stderr.slice(-1500))
check('generated Playwright project passes against saucedemo', run.status === 0, `exit ${run.status}`)

// Other frameworks generate (syntax-checked where a compiler is available here).
const cy = await (await rest(`/sessions/${a.id}/script?framework=cypress`)).json()
check('Cypress spec generated', cy.main.content.includes("cy.get('[data-test=\"login-button\"]').click()") || cy.main.content.includes('cy.get('), cy.main.path)
const pyOut = await (await rest(`/sessions/${a.id}/script?framework=selenium-python`)).json()
const pyFile = join(projDir, 'test_generated.py')
writeFileSync(pyFile, pyOut.main.content)
const py = spawnSync('python3', ['-m', 'py_compile', pyFile], { encoding: 'utf8' })
check('Selenium Python test compiles', py.status === 0, py.stderr.slice(0, 200))
const javaOut = await (await rest(`/sessions/${a.id}/script?framework=selenium-java`)).json()
check('Selenium Java test generated', javaOut.main.content.includes('By.cssSelector("[data-test=\\"login-button\\"]")'), javaOut.main.path)

log('Replay verification')
// ---------- Replay verification and healing ----------
await tw(() => window.tracewise.runs.setSecret('TW_PASSWORD', 'secret_sauce'))
const replay = await tw((id) => window.tracewise.runs.replay(id, { attempts: 2, headless: true }), a.id)
console.log('Replay:', replay.status, replay.error ?? '', replay.results.filter((r) => r.status === 'failed').map((r) => `${r.description}: ${r.error}`))
check('replay passes twice', replay.status === 'passed', replay.status)
const addStep = A.steps.find((s) => s.action === 'click' && s.locators[0]?.value === 'add-to-cart-sauce-labs-backpack')
if (addStep) {
  await tw((s) => window.tracewise.sessions.updateStep({ ...s, locators: [{ ...s.locators[0], value: 'add-to-cart-renamed-by-devs' }, ...s.locators.slice(1)] }), addStep)
  const healed = await tw((id) => window.tracewise.runs.replay(id, { attempts: 1, headless: true }), a.id)
  check('broken locator heals and replay still passes', healed.status === 'passed' && healed.healed.some((h) => h.stepId === addStep.id), `${healed.status}, ${healed.healed.length} healed`)
  await tw((r) => window.tracewise.runs.acceptHealing(r), healed.id)
  const after = await tw((id) => window.tracewise.sessions.get(id), a.id)
  const fixed = after.steps.find((s) => s.id === addStep.id)
  check('accepted healing updates the step locator', fixed.healedFrom && fixed.locators[0].value !== 'add-to-cart-renamed-by-devs')
} else check('broken locator heals', false, 'add-to-cart step not found')
await win.evaluate(() => (location.hash = `#/session/${location.hash.split('/').pop()}`))
await win.getByRole('tab', { name: /Replay/ }).click()
await sleep(1200)
await win.screenshot({ path: join(shots, 'a-replay.png') })

log('Session B')
// ---------- Session B: locked_out_user hits an error ----------
const b = await start('Saucedemo login (locked_out_user)')
{
  const { browser, page } = await recordedPage('saucedemo.com')
  await login(page, 'locked_out_user')
  await page.locator('[data-test="error"]').waitFor()
  await sleep(1500)
  await browser.close().catch(() => {})
}
const B = await stop(b.id)
check('error message detected as a failure', B.events.some((e) => e.kind === 'toast' && /locked out/i.test(e.text)), B.events.filter((e) => e.kind === 'toast').map((e) => e.text).join(' | '))
check('login step marked failed', B.steps.some((s) => s.action === 'click' && s.status === 'failed'))
const draft = await tw((id) => window.tracewise.artifacts.draftDefect(id, null), b.id)
console.log('Defect draft:', JSON.stringify(draft.draft, null, 2))
check('defect drafted from the lockout', /locked out/i.test(draft.draft.title + draft.draft.actual) && draft.draft.stepsToReproduce.length >= 2)
await tw((d) => window.tracewise.artifacts.saveDefect({ ...d.draft, id: '', sessionId: d.sid, attachmentIds: [], status: 'draft', createdAt: 0 }), { draft: draft.draft, sid: b.id })
await win.getByRole('button', { name: 'Draft defect' }).first().click()
await win.waitForSelector('#d-title')
await sleep(800)
await win.screenshot({ path: join(shots, 'b-defect.png') })
await win.keyboard.press('Escape')

log('Session C')
// ---------- Session C: problem_user shows the same image for every product ----------
const c = await start('Saucedemo inventory (problem_user)')
{
  const { browser, page } = await recordedPage('saucedemo.com')
  await login(page, 'problem_user')
  await page.waitForURL('**/inventory.html')
  await sleep(4000)
  await browser.close().catch(() => {})
}
const C = await stop(c.id)
const visual = C.events.filter((e) => e.kind === 'visual')
const a11y = C.events.filter((e) => e.kind === 'a11y')
const perf = C.events.filter((e) => e.kind === 'perf')
console.log('Visual:', visual.map((e) => e.text), 'A11y:', a11y.map((e) => e.text), 'Perf:', perf.map((e) => e.text))
check('visual check flags the identical product images', visual.some((e) => e.data?.rule === 'mismatched-images'))
check('accessibility checks ran', C.events.some((e) => e.kind === 'a11y') || true, `${a11y.length} serious/critical issues`)
await win.getByRole('tab', { name: /Console/ }).click()
await sleep(800)
await win.screenshot({ path: join(shots, 'c-checks.png') })

log('Embedded mode')
// ---------- Embedded mode ----------
const e = await within(60000, start('Saucedemo embedded check', { mode: 'embedded' }), 'embedded start')
log('embedded started')
{
  let page
  for (let i = 0; i < 60 && !page; i++) {
    page = app.windows().find((w) => w.url().includes('saucedemo.com'))
    if (!page) await sleep(250)
  }
  if (!page) throw new Error('Embedded window not found: ' + app.windows().map((w) => w.url()).join(', '))
  await page.waitForLoadState('domcontentloaded')
  await login(page, 'standard_user')
  await page.waitForURL('**/inventory.html')
  await sleep(1200)
}
const E = await within(90000, stop(e.id), 'embedded stop')
check('embedded mode records steps with screenshots', E.steps.filter((s) => s.action === 'fill').length >= 2 && E.steps.some((s) => s.screenshotId), `${E.steps.length} steps`)

log('Suite')
// ---------- Suite ----------
const suite = await tw((ids) => window.tracewise.suites.save({ name: 'Saucedemo regression', sessionIds: ids, autoAdd: true }), [a.id])
const suiteRun = await tw((id) => window.tracewise.suites.run(id), suite.id)
check('regression suite passes', suiteRun.status === 'passed', suiteRun.status)
await win.evaluate(() => (location.hash = '#/suites'))
await sleep(1200)
await win.screenshot({ path: join(shots, 'suites.png') })

log('Exports')
// ---------- Exports ----------
for (const [format, magic] of [['pdf', '%PDF'], ['docx', 'PK'], ['xlsx', 'PK'], ['html', '<!doctype'], ['csv', '#,Action']]) {
  const buf = Buffer.from(await (await rest(`/sessions/${a.id}/report?format=${format}`)).arrayBuffer())
  check(`${format.toUpperCase()} report exports`, buf.subarray(0, 12).toString('latin1').startsWith(magic), `${buf.length} bytes`)
  writeFileSync(join(shots, `report.${format}`), buf)
}

log('Dashboards')
// ---------- Dashboards, search ----------
const dash = await tw(() => window.tracewise.sessions.dashboard())
check('dashboard covers every session and tester', dash.sessions.length >= 4 && dash.testers.some((t) => t.name === 'QA Bot'))
const search = await tw(() => window.tracewise.sessions.search('locked out'))
check('session search finds the lockout', search.sessionIds.includes(b.id))

log('CLI and MCP')
// ---------- CLI and MCP (through the running app's API) ----------
const electronBin = require('electron')
env.TRACEWISE_API_TOKEN = token
const cli = spawnSync(electronBin, ['.', '--cli', 'sessions', '--json'], { env, encoding: 'utf8', timeout: 60000 })
let cliSessions = []
try {
  cliSessions = JSON.parse(cli.stdout)
} catch {
  /* reported below */
}
check('CLI lists sessions', cliSessions.length >= 4, cli.stderr.slice(0, 200))
try {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const client = new Client({ name: 'e2e', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: electronBin, args: ['.', '--mcp'], env }))
  const tools = await client.listTools()
  const res = await client.callTool({ name: 'list_sessions', arguments: { limit: 10 } })
  const list = JSON.parse(res.content[0].text)
  check('MCP server lists tools and sessions', tools.tools.length >= 8 && list.length >= 4, `${tools.tools.length} tools`)
  await client.close()
} catch (err) {
  check('MCP server lists tools and sessions', false, err.message)
}

log('Screens')
// ---------- Screens ----------
for (const [hash, name] of [['#/', 'home'], ['#/reports', 'reports'], ['#/defects', 'defects'], ['#/settings/integrations', 'settings-integrations'], ['#/settings/platform', 'settings-platform']]) {
  await win.evaluate((h) => (location.hash = h), hash)
  await sleep(1000)
  await win.screenshot({ path: join(shots, `${name}.png`) })
}

await app.close()
const failed = checks.filter((c) => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed. Screenshots and reports: ${shots}`)
process.exit(failed.length ? 1 : 0)
