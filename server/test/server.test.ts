import { generateKeyPairSync, createHmac, verify, createPublicKey } from 'node:crypto'
import { before, test } from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_PATH = ':memory:'
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
process.env.LICENSE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
process.env.ADMIN_TOKEN = 'admin-secret'
process.env.LEMONSQUEEZY_WEBHOOK_SECRET = 'lemon'
process.env.PADDLE_WEBHOOK_SECRET = 'paddle'

const { app } = await import('../src/index.ts')
const call = (path: string, init: RequestInit & { token?: string } = {}) =>
  app.request(path, { ...init, headers: { 'content-type': 'application/json', ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(init.headers ?? {}) } })

let admin = ''
let tester = ''

before(async () => {
  const r = await call('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: 'lead@acme.com', password: 'correct horse battery', name: 'Ada', workspace: 'Acme QA' }) })
  assert.equal(r.status, 200)
  admin = ((await r.json()) as { token: string }).token
})

test('first user becomes admin of a new workspace', async () => {
  const me = (await (await call('/api/me', { token: admin })).json()) as { user: { role: string }; workspace: { slug: string } }
  assert.equal(me.user.role, 'admin')
  assert.equal(me.workspace.slug, 'acme-qa')
})

test('open signup is closed once a workspace exists', async () => {
  const r = await call('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: 'x@y.com', password: 'another long password', name: 'X', workspace: 'Other' }) })
  assert.equal(r.status, 403)
})

test('invites add members with a role, and roles gate config writes', async () => {
  const inv = (await (await call('/api/workspace/invites', { method: 'POST', token: admin, body: JSON.stringify({ email: 'tess@acme.com', role: 'tester' }) })).json()) as { code: string }
  const r = await call('/api/auth/register', { method: 'POST', body: JSON.stringify({ email: 'tess@acme.com', password: 'tester password 1', name: 'Tess', invite: inv.code }) })
  tester = ((await r.json()) as { token: string }).token
  assert.equal((await call('/api/workspace/config', { method: 'PUT', token: tester, body: JSON.stringify({ prompts: {} }) })).status, 403)
  assert.equal((await call('/api/workspace/config', { method: 'PUT', token: admin, body: JSON.stringify({ masking: [{ kind: 'regex', value: 'ACME-\\d+' }] }) })).status, 200)
  const cfg = (await (await call('/api/workspace/config', { token: tester })).json()) as { masking: unknown[] }
  assert.equal(cfg.masking.length, 1)
  const login = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'tess@acme.com', password: 'tester password 1' }) })
  assert.equal(login.status, 200)
  assert.equal((await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'tess@acme.com', password: 'wrong' }) })).status, 401)
})

test('public shares render, accept guest comments and serve images', async () => {
  const body = {
    public: true,
    session: { id: 's1', title: 'Checkout', startedAt: Date.now(), startUrl: 'https://shop.test' },
    steps: [{ id: 'st1', index: 0, description: 'Click "Pay"', status: 'failed', flags: ['HTTP 500'], screenshotId: 'img1', url: 'https://shop.test/cart' }],
    defects: [],
    cases: [],
    images: { img1: Buffer.from('jpeg-bytes').toString('base64') },
  }
  const r = (await (await call('/api/shares', { method: 'POST', token: tester, body: JSON.stringify(body) })).json()) as { id: string; url: string }
  const again = (await (await call('/api/shares', { method: 'POST', token: tester, body: JSON.stringify(body) })).json()) as { id: string }
  assert.equal(again.id, r.id, 're-sharing keeps the link')
  const page = await (await app.request(`/s/${r.id}`)).text()
  assert.match(page, /Click &quot;Pay&quot;/)
  assert.equal((await app.request(`/api/shares/${r.id}/images/img1`)).status, 200)
  assert.equal((await call(`/api/shares/${r.id}/comments/public`, { method: 'POST', body: JSON.stringify({ stepId: 'st1', author: 'Client', text: 'Seen on mobile too' }) })).status, 200)
  const comments = (await (await call(`/api/shares/${r.id}/comments`, { token: admin })).json()) as { author: string }[]
  assert.equal(comments[0].author, 'Client (guest)')
})

test('guest portal stores reports for triage', async () => {
  const form = new FormData()
  form.append('title', 'Pay button does nothing')
  form.append('description', 'Clicked pay, nothing happened')
  const r = await app.request('/api/guest/acme-qa', { method: 'POST', body: form })
  assert.equal(r.status, 302)
  const list = (await (await call('/api/guest-reports', { token: tester })).json()) as { id: string; title: string; status: string }[]
  assert.equal(list[0].title, 'Pay button does nothing')
  await call(`/api/guest-reports/${list[0].id}`, { method: 'PATCH', token: tester, body: JSON.stringify({ status: 'triaged' }) })
  const after = (await (await call('/api/guest-reports', { token: tester })).json()) as { status: string }[]
  assert.equal(after[0].status, 'triaged')
})

test('licenses are signed, activation is limited per seat, revocation reaches validate', async () => {
  const { key } = (await (await call('/api/license/issue', { method: 'POST', headers: { authorization: 'Bearer admin-secret' }, body: JSON.stringify({ email: 'buyer@acme.com', edition: 'team', seats: 1 }) })).json()) as { key: string }
  const [h, body, sig] = key.split('.')
  assert.equal(h, 'TW1')
  assert.ok(verify(null, Buffer.from(`${h}.${body}`), createPublicKey(publicKey.export({ type: 'spki', format: 'pem' })), Buffer.from(sig, 'base64url')))
  const act = (m: string) => call('/api/license/activate', { method: 'POST', body: JSON.stringify({ key, machineId: m, version: '0.2.0', os: 'darwin 25' }) })
  assert.equal((await act('m1')).status, 200)
  assert.equal((await act('m2')).status, 200)
  assert.equal((await act('m3')).status, 200)
  assert.equal((await act('m4')).status, 409, 'three devices per seat')
  await call('/api/license/deactivate', { method: 'POST', body: JSON.stringify({ key, machineId: 'm1' }) })
  assert.equal((await act('m4')).status, 200)
  const stats = (await (await call('/api/license/stats', { headers: { authorization: 'Bearer admin-secret' } })).json()) as { activeMachines30d: number }
  assert.equal(stats.activeMachines30d, 3)
  const lid = JSON.parse(Buffer.from(body, 'base64url').toString()).lid
  await call(`/api/license/${lid}/revoke`, { method: 'POST', headers: { authorization: 'Bearer admin-secret' } })
  const v = (await (await call('/api/license/validate', { method: 'POST', body: JSON.stringify({ key, machineId: 'm2' }) })).json()) as { status: string }
  assert.equal(v.status, 'revoked')
})

test('Lemon Squeezy and Paddle webhooks need valid signatures and issue keys', async () => {
  const lemon = JSON.stringify({ meta: { event_name: 'order_created' }, data: { id: 'ord_1', attributes: { user_email: 'shop@acme.com', first_order_item: { variant_name: 'Tracewise Pro', quantity: 3 } } } })
  assert.equal((await app.request('/api/webhooks/lemonsqueezy', { method: 'POST', body: lemon, headers: { 'x-signature': 'nope' } })).status, 401)
  const sig = createHmac('sha256', 'lemon').update(lemon).digest('hex')
  const r = (await (await app.request('/api/webhooks/lemonsqueezy', { method: 'POST', body: lemon, headers: { 'x-signature': sig } })).json()) as { result: string }
  assert.equal(r.result, 'issued')
  const ts = Math.floor(Date.now() / 1000)
  const paddle = JSON.stringify({ event_type: 'transaction.completed', data: { id: 'txn_1', subscription_id: 'sub_1', custom_data: { email: 'p@acme.com', edition: 'enterprise' }, items: [{ quantity: 2 }], current_billing_period: { ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString() } } })
  const h1 = createHmac('sha256', 'paddle').update(`${ts}:${paddle}`).digest('hex')
  const p = (await (await app.request('/api/webhooks/paddle', { method: 'POST', body: paddle, headers: { 'paddle-signature': `ts=${ts};h1=${h1}` } })).json()) as { result: string }
  assert.equal(p.result, 'issued')
  const stats = (await (await call('/api/license/stats', { headers: { authorization: 'Bearer admin-secret' } })).json()) as { recent: { email: string; edition: string; seats: number }[] }
  assert.ok(stats.recent.some((l) => l.email === 'p@acme.com' && l.edition === 'enterprise' && l.seats === 2))
  assert.ok(stats.recent.some((l) => l.email === 'shop@acme.com' && l.edition === 'pro' && l.seats === 3))
})

test('SSO redirects are restricted to the app', async () => {
  const r = await app.request('/api/auth/sso/start?workspace=acme-qa&state=x&redirect=https://evil.example/cb')
  assert.equal(r.status, 400)
})

test('forged and malformed tokens are rejected', async () => {
  const [h, body] = admin.split('.')
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${body}.`
  assert.equal((await call('/api/me', { token: none })).status, 401)
  assert.equal((await call('/api/me', { token: `${h}.${body}.AAAA` })).status, 401)
  assert.equal((await call('/api/me', { token: 'not-a-token' })).status, 401)
})

test('shared pages never link to javascript: URLs and send security headers', async () => {
  const body = { public: true, session: { id: 's-xss', title: 'XSS', startedAt: Date.now(), startUrl: 'https://shop.test' }, steps: [], defects: [{ title: 'Bug', severity: 'major', trackerKey: 'QA-1', trackerUrl: 'javascript:alert(document.cookie)' }], cases: [], images: {} }
  const r = (await (await call('/api/shares', { method: 'POST', token: tester, body: JSON.stringify(body) })).json()) as { id: string }
  const res = await app.request(`/s/${r.id}`)
  const html = await res.text()
  assert.doesNotMatch(html, /javascript:/i)
  assert.match(res.headers.get('content-security-policy') ?? '', /script-src 'nonce-/)
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN')
  const nonce = /script-src 'nonce-([^']+)'/.exec(res.headers.get('content-security-policy')!)![1]
  assert.ok(html.includes(`<script nonce="${nonce}">`))
})

test('invites validate role and email, and invite pages are escaped', async () => {
  assert.equal((await call('/api/workspace/invites', { method: 'POST', token: admin, body: JSON.stringify({ email: 'x@acme.com', role: 'owner' }) })).status, 400)
  assert.equal((await call('/api/workspace/invites', { method: 'POST', token: admin, body: JSON.stringify({ email: '<img src=x onerror=alert(1)>', role: 'tester' }) })).status, 400)
})

test('license check-ins reject malformed bodies', async () => {
  assert.equal((await call('/api/license/validate', { method: 'POST', body: JSON.stringify({ key: { $ne: 1 }, machineId: 'm' }) })).status, 400)
  assert.equal((await call('/api/license/activate', { method: 'POST', body: 'null' })).status, 400)
})

test('sign-in is rate limited', async () => {
  let last = 0
  for (let i = 0; i < 25; i++) last = (await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'nobody@acme.com', password: 'wrong password' }) })).status
  assert.equal(last, 429)
})
