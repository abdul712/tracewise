// End-to-end test for voice and typed commands: runs commands against a local shop page in
// browser and embedded modes and checks that each one is recorded as a normal step.
// With VOICE_WAV (a spoken "click login"), it also downloads a local speech model and speaks
// the command through a fake microphone.
// Run: npm run build && node e2e/voice.mjs
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright-core'

const shots = process.env.SHOTS_DIR ?? mkdtempSync(join(tmpdir(), 'tw-voice-'))
mkdirSync(shots, { recursive: true })
const wav = process.env.VOICE_WAV

const PAGE = `<!doctype html><html><head><title>Swag Shop</title><style>
body{font-family:system-ui;margin:40px}form,#shop{display:flex;flex-direction:column;gap:10px;width:360px}#shop{display:none}
.item{display:flex;justify-content:space-between;align-items:center;border:1px solid #ddd;padding:8px;border-radius:6px}</style></head>
<body><h1>Swag Shop</h1>
<form id="login" onsubmit="event.preventDefault();login()">
<label for="user">Username</label><input id="user" placeholder="Username">
<label for="pw">Password</label><input id="pw" type="password" placeholder="Password">
<label><input type="checkbox" id="remember"> Remember me</label>
<button type="submit" data-test="login-button">Login</button></form>
<div id="shop"><h2>Products</h2>
<label for="sort">Sort</label><select id="sort"><option value="az">Name (A to Z)</option><option value="lohi">Price (low to high)</option><option value="hilo">Price (high to low)</option></select>
<div class="item"><span>Backpack $29.99</span><button onclick="add(this)">Add to cart</button></div>
<div class="item"><span>Bike Light $9.99</span><button onclick="add(this)">Add to cart</button></div>
<div class="item"><span>Bolt T-Shirt $15.99</span><button onclick="add(this)">Add to cart</button></div>
<p id="cart">0 items in cart</p></div>
<script>let n=0;function login(){document.getElementById('login').style.display='none';document.getElementById('shop').style.display='flex';history.pushState({},'','/inventory')}
function add(b){n++;b.textContent='Remove';document.getElementById('cart').textContent=n+(n===1?' item':' items')+' in cart'}</script>
</body></html>`

const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(PAGE)
}).listen(0)
const url = `http://127.0.0.1:${server.address().port}/`

const userData = mkdtempSync(join(tmpdir(), 'tw-voice-data-'))
const micArgs = wav ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] : []
const app = await electron.launch({ args: ['.', ...micArgs], env: { ...process.env, TRACEWISE_USER_DATA: userData } })
app.process().stdout?.on('data', (d) => process.env.DEBUG_APP && process.stdout.write(`[app] ${d}`))
app.process().stderr?.on('data', (d) => process.env.DEBUG_APP && process.stderr.write(`[app] ${d}`))
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`)
}
process.on('uncaughtException', async (err) => {
  console.error(err)
  await app.close().catch(() => {})
  server.close()
  process.exit(1)
})

const win = await app.firstWindow()
await win.waitForSelector('text=One session. Every QA artifact.')
await win.evaluate(() => window.tracewise.settings.update({ onboarded: true, tourSeen: true }))
const run = (text) => win.evaluate((t) => window.tracewise.recorder.command(t), text)
const steps = async (id) => (await win.evaluate((s) => window.tracewise.sessions.get(s), id)).steps

// ---------- browser mode ----------
const session = await win.evaluate((u) => window.tracewise.recorder.start({ projectId: null, title: 'Voice commands', startUrl: u, type: 'scripted', mode: 'browser' }), url)
await new Promise((r) => setTimeout(r, 1500))

const said = [
  ['Type standard underscore user into Username', true],
  ['enter secret sauce in the password field', true],
  ['check Remember me', true],
]
for (const [text, want] of said) {
  const r = await run(text)
  check(`command: ${text}`, r.ok === want, r.message)
}

if (wav) {
  await win.evaluate(() => window.tracewise.settings.update({ voice: { engine: 'local', localModel: 'moonshine-tiny' } }))
  const t0 = Date.now()
  await win.evaluate(() => window.tracewise.speech.download('moonshine-tiny'))
  const models = await win.evaluate(() => window.tracewise.speech.models())
  check('speech model downloaded', models.find((m) => m.id === 'moonshine-tiny')?.installed === true, JSON.stringify(models))
  console.log(`      (download took ${Math.round((Date.now() - t0) / 1000)} s)`)
  const bar = app.windows().find((w) => w.url().includes('#/recorder'))
  const heard = win.evaluate(() => new Promise((resolve) => window.tracewise.on('recorder:command', resolve)))
  await bar.getByTestId('voice-command').click()
  await new Promise((r) => setTimeout(r, 3500))
  await bar.getByTestId('voice-command').click()
  const result = await Promise.race([heard, new Promise((r) => setTimeout(() => r({ ok: false, message: 'timeout', text: '' }), 60_000))])
  check(`voice: heard "${result.text}"`, result.ok === true && /log ?in/i.test(result.text), result.message)
  await bar.screenshot({ path: join(shots, 'voice-bar.png') })

  // Hands-free (Pro; development builds unlock it): one press, then phrases run after a pause.
  await win.evaluate(() => window.tracewise.settings.update({ voice: { handsFree: true, silenceMs: 600 } }))
  await new Promise((r) => setTimeout(r, 500))
  const heard2 = win.evaluate(() => new Promise((resolve) => window.tracewise.on('recorder:command', resolve)))
  await bar.getByTestId('voice-command').click()
  const hf = await Promise.race([heard2, new Promise((r) => setTimeout(() => r({ text: '' }), 30_000))])
  await bar.getByTestId('voice-command').click()
  await win.evaluate(() => window.tracewise.settings.update({ voice: { handsFree: false } }))
  // The login form is gone by now, so the command itself may fail; hearing it is what counts.
  check(`hands-free: heard "${hf.text}"`, /log ?in/i.test(hf.text ?? ''), JSON.stringify(hf))
} else {
  const r = await run('click Login')
  check('command: click Login', r.ok, r.message)
}

const after = [
  ['verify text Products', true],
  ['Select Price (low to high) from the sort dropdown', true],
  ['click the second Add to cart button', true],
  ['verify text 1 item in cart', true],
  ['verify the URL contains inventory', true],
  ['verify text Free shipping banner', false],
  ['Problem: the total is wrong', true],
  ['what a lovely day', false],
]
for (const [text, want] of after) {
  const r = await run(text)
  check(`command: ${text}`, r.ok === want, r.message)
}

const s1 = await steps(session.id)
const has = (pred) => s1.some(pred)
check('step: fill username', has((s) => s.action === 'fill' && s.value === 'standard_user'))
check('step: fill password (secret)', has((s) => s.action === 'fill' && s.secret === true && !s.value))
check('step: check remember', has((s) => s.action === 'check'))
check('step: click Login', has((s) => s.action === 'click' && /Login/.test(s.description)))
check('step: select sort', has((s) => s.action === 'select' && s.value === 'lohi'))
check('step: second add to cart', has((s) => s.action === 'click' && /Add to cart/.test(s.description)))
check('step: text assertion', has((s) => s.action === 'assert' && s.assertion?.kind === 'text' && /1 item in cart/.test(s.assertion.expected ?? '')))
check('step: url assertion', has((s) => s.action === 'assert' && s.assertion?.kind === 'url'))
check('step: failed assertion recorded', has((s) => s.action === 'assert' && s.status === 'failed' && /Free shipping/.test(s.description)))
check('step: problem note', has((s) => s.action === 'note' && s.noteTag === 'problem'))
console.log(s1.map((s) => `      ${s.index + 1}. [${s.status}] ${s.description}`).join('\n'))
await win.evaluate(() => window.tracewise.recorder.stop())

// ---------- embedded mode (Chrome DevTools Protocol input) ----------
const s2 = await win.evaluate((u) => window.tracewise.recorder.start({ projectId: null, title: 'Embedded voice', startUrl: u, type: 'scripted', mode: 'embedded' }), url)
await new Promise((r) => setTimeout(r, 1500))
for (const [text, want] of [
  ['type standard user into Username', true],
  ['click Login', true],
  ['click the first Add to cart button', true],
  ['verify text 1 item in cart', true],
  ['press Escape', true],
  ['go back', true],
]) {
  const r = await run(text)
  check(`embedded: ${text}`, r.ok === want, r.message)
}
const e = await steps(s2.id)
check('embedded step: fill', e.some((s) => s.action === 'fill' && s.value === 'standard user'))
check('embedded step: click Login', e.some((s) => s.action === 'click' && /Login/.test(s.description)))
check('embedded step: add to cart', e.some((s) => s.action === 'click' && /Add to cart/.test(s.description)))
check('embedded step: assertion', e.some((s) => s.action === 'assert' && s.status === 'passed'))
await win.evaluate(() => window.tracewise.recorder.stop())

// ---------- settings page ----------
// Stopping opens the session page; go to Settings after that.
await new Promise((r) => setTimeout(r, 1500))
await win.evaluate(() => (location.hash = '#/settings/voice'))
await win.waitForSelector('text=Moonshine Base', { timeout: 10_000 }).catch(() => undefined)
await win.screenshot({ path: join(shots, 'settings-voice.png') })
check('settings: voice section', (await win.locator('text=Moonshine Base').count()) > 0)

await app.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(failed.length ? `${failed.length} failed` : 'All voice checks passed')
console.log(`Screenshots: ${shots}`)
process.exit(failed.length ? 1 : 0)
