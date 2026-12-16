import { before, test } from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_PATH = ':memory:'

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

test('sign-in is rate limited', async () => {
  let last = 0
  for (let i = 0; i < 25; i++) last = (await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'nobody@acme.com', password: 'wrong password' }) })).status
  assert.equal(last, 429)
})
