import { randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, normalize, resolve, sep } from 'node:path'
import { serve } from '@hono/node-server'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { NONCE, secureHeaders } from 'hono/secure-headers'
import { checkPassword, hashPassword, requireAuth, requireRole, sign, type AuthVars, type Role } from './auth.ts'
import { all, one, run } from './db.ts'
import * as license from './license.ts'
import { adminPage, guestForm, shareView } from './pages.ts'
import { rateLimit } from './ratelimit.ts'
import { oidcCallback, samlAcs, startSso, type SsoConfig } from './sso.ts'

const PORT = Number(process.env.PORT ?? 8787)
const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/+$/, '')
const UPDATES_DIR = process.env.UPDATES_DIR ? resolve(process.env.UPDATES_DIR) : null
const MAX_SHARE_BYTES = 60 * 1024 * 1024

export const app = new Hono<{ Variables: AuthVars }>()

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'workspace'

function adminToken(c: Context): boolean {
  const want = process.env.ADMIN_TOKEN
  const got = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
  return Boolean(want && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want)))
}

const ROLES: Role[] = ['tester', 'lead', 'admin']
const escHtml = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Security headers on every response; HTML pages may only run their own nonce-tagged script.
app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: [NONCE],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      objectSrc: ["'none'"],
    },
    referrerPolicy: 'no-referrer',
  }),
)
const nonce = (c: Context) => (c.get('secureHeadersNonce' as never) as string | undefined) ?? ''

// Request size limits: shares carry screenshots, everything else is small.
app.use('/api/shares', bodyLimit({ maxSize: MAX_SHARE_BYTES, onError: (c) => c.json({ error: 'This session is too large to share (60 MB limit).' }, 413) }))
app.use('/api/guest/*', bodyLimit({ maxSize: 6 * 1024 * 1024, onError: (c) => c.text('This report is too large.', 413) }))
app.use('*', async (c, next) => {
  if (c.req.path === '/api/shares' || c.req.path.startsWith('/api/guest/')) return next()
  return bodyLimit({ maxSize: 1024 * 1024, onError: (cx) => cx.json({ error: 'Request body is too large.' }, 413) })(c, next)
})

// Brute-force and spam protection on the public routes.
const authLimit = rateLimit('sign-in', 20, 5 * 60_000)
app.use('/api/auth/login', authLimit)
app.use('/api/auth/register', authLimit)
app.use('/api/auth/sso/*', authLimit)
app.use('/api/guest/*', rateLimit('report', 20, 10 * 60_000))
app.use('/api/shares/:id/comments/public', rateLimit('comment', 30, 10 * 60_000))
app.use('/api/license/*', rateLimit('license', 60, 60_000))
app.use('/api/webhooks/*', rateLimit('webhook', 300, 60_000))

app.get('/health', (c) => c.json({ ok: true }))

// ---------- Accounts ----------

app.post('/api/auth/register', async (c) => {
  const b = await c.req.json<{ email?: string; password?: string; name?: string; workspace?: string; invite?: string }>()
  const email = (b.email ?? '').trim().toLowerCase()
  if (!/^\S+@\S+\.\S+$/.test(email) || (b.password ?? '').length < 10 || !b.name?.trim()) return c.json({ error: 'Enter a name, a valid email and a password of at least 10 characters.' }, 400)
  if (one('SELECT 1 FROM users WHERE email = ?', email)) return c.json({ error: 'An account with this email exists. Sign in instead.' }, 409)
  let workspaceId: string
  let role: Role
  if (b.invite) {
    const inv = one<{ workspace_id: string; email: string; role: Role; expires_at: number }>('SELECT * FROM invites WHERE code = ?', b.invite)
    if (!inv || inv.expires_at < Date.now()) return c.json({ error: 'This invite is not valid or has expired.' }, 400)
    if (inv.email.toLowerCase() !== email) return c.json({ error: 'This invite was sent to a different email.' }, 400)
    workspaceId = inv.workspace_id
    role = inv.role
    run('DELETE FROM invites WHERE code = ?', b.invite)
  } else {
    // Creating a workspace is allowed when the server has none yet, or when ALLOW_SIGNUP is on.
    const any = one('SELECT 1 FROM workspaces')
    if (any && process.env.ALLOW_SIGNUP !== 'true') return c.json({ error: 'Ask a workspace admin for an invite.' }, 403)
    if (!b.workspace?.trim()) return c.json({ error: 'Enter a workspace name.' }, 400)
    workspaceId = randomUUID()
    let slug = slugify(b.workspace)
    if (one('SELECT 1 FROM workspaces WHERE slug = ?', slug)) slug = `${slug}-${workspaceId.slice(0, 4)}`
    run('INSERT INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)', workspaceId, b.workspace.trim(), slug, Date.now())
    role = 'admin'
  }
  const userId = randomUUID()
  run('INSERT INTO users (id, email, name, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)', userId, email, b.name.trim(), hashPassword(b.password!), Date.now())
  run('INSERT INTO members (workspace_id, user_id, role) VALUES (?, ?, ?)', workspaceId, userId, role)
  return c.json({ token: sign({ sub: userId, ws: workspaceId }) })
})

app.post('/api/auth/login', async (c) => {
  const b = await c.req.json<{ email?: string; password?: string; workspace?: string }>()
  const user = one<{ id: string; pass_hash: string | null }>('SELECT id, pass_hash FROM users WHERE email = ?', (b.email ?? '').trim().toLowerCase())
  if (!user?.pass_hash || !checkPassword(b.password ?? '', user.pass_hash)) return c.json({ error: 'Wrong email or password.' }, 401)
  const member = b.workspace
    ? one<{ workspace_id: string }>('SELECT m.workspace_id FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? AND w.slug = ?', user.id, b.workspace)
    : one<{ workspace_id: string }>('SELECT workspace_id FROM members WHERE user_id = ?', user.id)
  if (!member) return c.json({ error: 'You are not a member of a workspace.' }, 403)
  return c.json({ token: sign({ sub: user.id, ws: member.workspace_id }) })
})

app.get('/api/auth/sso/start', async (c) => {
  try {
    return c.redirect(await startSso(c.req.query('workspace') ?? '', c.req.query('state') ?? '', c.req.query('redirect') ?? ''))
  } catch (err) {
    return c.text((err as Error).message, 400)
  }
})

app.get('/api/auth/oidc/callback', async (c) => {
  try {
    if (c.req.query('error')) throw new Error(c.req.query('error_description') ?? c.req.query('error'))
    return c.redirect(await oidcCallback(c.req.query('state') ?? '', c.req.query('code') ?? ''))
  } catch (err) {
    return c.text(`Sign-in failed: ${(err as Error).message}`, 400)
  }
})

app.post('/api/auth/saml/acs', async (c) => {
  try {
    const form = await c.req.parseBody()
    return c.redirect(await samlAcs(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, String(v)]))))
  } catch (err) {
    return c.text(`Sign-in failed: ${(err as Error).message}`, 400)
  }
})

// ---------- Workspace ----------

const api = new Hono<{ Variables: AuthVars }>()
api.use('*', requireAuth)

api.get('/me', (c) => {
  const ws = one<{ id: string; name: string; slug: string }>('SELECT id, name, slug FROM workspaces WHERE id = ?', c.get('workspaceId'))
  return c.json({ user: c.get('user'), workspace: ws })
})

api.get('/workspace/config', (c) => {
  const ws = one<{ config: string }>('SELECT config FROM workspaces WHERE id = ?', c.get('workspaceId'))
  return c.json(JSON.parse(ws?.config ?? '{}'))
})

api.put('/workspace/config', requireRole('lead', 'admin'), async (c) => {
  const incoming = await c.req.json<Record<string, unknown>>()
  const current = JSON.parse(one<{ config: string }>('SELECT config FROM workspaces WHERE id = ?', c.get('workspaceId'))!.config) as Record<string, unknown>
  // Only admins change permissions.
  if (c.get('user').role !== 'admin') delete incoming.permissions
  run('UPDATE workspaces SET config = ? WHERE id = ?', JSON.stringify({ ...current, ...incoming }), c.get('workspaceId'))
  return c.json({ ok: true })
})

api.get('/workspace/members', (c) => c.json(all('SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY u.name', c.get('workspaceId'))))

api.patch('/workspace/members/:id', requireRole('admin'), async (c) => {
  const { role } = await c.req.json<{ role: Role }>()
  if (!['tester', 'lead', 'admin'].includes(role)) return c.json({ error: 'Unknown role' }, 400)
  if (c.req.param('id') === c.get('user').id) return c.json({ error: 'You cannot change your own role.' }, 400)
  run('UPDATE members SET role = ? WHERE workspace_id = ? AND user_id = ?', role, c.get('workspaceId'), c.req.param('id'))
  return c.json({ ok: true })
})

api.post('/workspace/invites', requireRole('admin'), async (c) => {
  const { email, role } = await c.req.json<{ email: string; role: Role }>()
  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) return c.json({ error: 'Enter a valid email address.' }, 400)
  if (!ROLES.includes(role)) return c.json({ error: 'Unknown role' }, 400)
  const code = randomUUID().replace(/-/g, '')
  run('INSERT INTO invites (code, workspace_id, email, role, expires_at) VALUES (?, ?, ?, ?, ?)', code, c.get('workspaceId'), email.trim().toLowerCase(), role, Date.now() + 7 * 86_400_000)
  return c.json({ inviteUrl: `${PUBLIC_URL}/invite/${code}`, code })
})

api.put('/workspace/sso', requireRole('admin'), async (c) => {
  const cfg = await c.req.json<SsoConfig>()
  if (cfg.type === 'oidc' && (!cfg.issuer || !cfg.clientId)) return c.json({ error: 'OIDC needs issuer and clientId.' }, 400)
  if (cfg.type === 'saml' && (!cfg.entryPoint || !cfg.idpCert)) return c.json({ error: 'SAML needs entryPoint and idpCert.' }, 400)
  run('UPDATE workspaces SET sso = ? WHERE id = ?', JSON.stringify(cfg), c.get('workspaceId'))
  return c.json({ ok: true, oidcRedirectUri: `${PUBLIC_URL}/api/auth/oidc/callback`, samlAcsUrl: `${PUBLIC_URL}/api/auth/saml/acs` })
})

// ---------- Shared sessions and debrief ----------

api.post('/shares', async (c) => {
  const raw = await c.req.text()
  if (raw.length > MAX_SHARE_BYTES) return c.json({ error: 'This session is too large to share (60 MB limit).' }, 413)
  const body = JSON.parse(raw) as { public: boolean; session: { id: string; title: string }; images: Record<string, string> } & Record<string, unknown>
  // Re-sharing the same session replaces the earlier copy and keeps its link.
  const existing = one<{ id: string }>("SELECT id FROM shares WHERE workspace_id = ? AND json_extract(data, '$.session.id') = ?", c.get('workspaceId'), body.session.id)
  const id = existing?.id ?? randomUUID().replace(/-/g, '').slice(0, 16)
  const { images, ...data } = body
  if (existing) {
    run('UPDATE shares SET public = ?, title = ?, data = ? WHERE id = ?', body.public ? 1 : 0, body.session.title, JSON.stringify(data), id)
    run('DELETE FROM share_images WHERE share_id = ?', id)
  } else {
    run('INSERT INTO shares (id, workspace_id, public, title, data, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, c.get('workspaceId'), body.public ? 1 : 0, body.session.title, JSON.stringify(data), c.get('user').id, Date.now())
  }
  for (const [imageId, b64] of Object.entries(images ?? {})) run('INSERT INTO share_images (share_id, image_id, data) VALUES (?, ?, ?)', id, imageId, Buffer.from(b64, 'base64'))
  return c.json({ id, url: `${PUBLIC_URL}/s/${id}` })
})

api.get('/shares/:id/comments', (c) => {
  const share = one('SELECT 1 FROM shares WHERE id = ? AND workspace_id = ?', c.req.param('id'), c.get('workspaceId'))
  if (!share) return c.json({ error: 'Not found' }, 404)
  return c.json(all<{ id: string; stepId: string; author: string; text: string; timestamp: number }>('SELECT id, step_id AS stepId, author, text, created_at AS timestamp FROM comments WHERE share_id = ? ORDER BY created_at', c.req.param('id')))
})

api.post('/shares/:id/comments', async (c) => {
  const share = one('SELECT 1 FROM shares WHERE id = ? AND workspace_id = ?', c.req.param('id'), c.get('workspaceId'))
  if (!share) return c.json({ error: 'Not found' }, 404)
  const { stepId, text } = await c.req.json<{ stepId: string; text: string }>()
  run('INSERT INTO comments (id, share_id, step_id, author, text, created_at) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), c.req.param('id'), stepId, c.get('user').name, String(text).slice(0, 4000), Date.now())
  return c.json({ ok: true })
})

// ---------- Guest reports ----------

api.get('/guest-reports', (c) =>
  c.json(
    all<{ id: string; data: string; status: string; created_at: number }>('SELECT id, data, status, created_at FROM guest_reports WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200', c.get('workspaceId')).map((r) => ({
      ...(JSON.parse(r.data) as object),
      id: r.id,
      status: r.status,
      createdAt: r.created_at,
    })),
  ),
)

api.patch('/guest-reports/:id', async (c) => {
  const { status } = await c.req.json<{ status: string }>()
  if (!['new', 'triaged', 'filed', 'dismissed', 'duplicate'].includes(status)) return c.json({ error: 'Unknown status' }, 400)
  run('UPDATE guest_reports SET status = ? WHERE id = ? AND workspace_id = ?', status, c.req.param('id'), c.get('workspaceId'))
  return c.json({ ok: true })
})

// ---------- Audit log ----------

api.post('/audit', async (c) => {
  const e = await c.req.json<{ id: string; at: number }>()
  run('INSERT OR IGNORE INTO audit (id, workspace_id, at, data) VALUES (?, ?, ?, ?)', e.id ?? randomUUID(), c.get('workspaceId'), e.at ?? Date.now(), JSON.stringify(e))
  return c.json({ ok: true })
})

api.get('/audit', requireRole('admin'), (c) => {
  const since = Number(c.req.query('since') ?? 0)
  return c.json(all<{ data: string }>('SELECT data FROM audit WHERE workspace_id = ? AND at >= ? ORDER BY at DESC LIMIT 5000', c.get('workspaceId'), since).map((r) => JSON.parse(r.data)))
})

// ---------- Public pages ----------

app.get('/s/:id', (c) => {
  const share = one<{ id: string; public: number; data: string }>('SELECT id, public, data FROM shares WHERE id = ?', c.req.param('id'))
  if (!share) return c.text('Not found', 404)
  if (!share.public) {
    return c.html(`<p style="font-family:system-ui;padding:40px">This session is shared with your workspace. Open it in Tracewise, or ask the owner for a public link.</p>`, 403)
  }
  const comments = all<{ stepId: string; author: string; text: string; created_at: number }>('SELECT step_id AS stepId, author, text, created_at FROM comments WHERE share_id = ? ORDER BY created_at', share.id)
  return c.html(shareView(share.id, JSON.parse(share.data), comments, true, nonce(c)))
})

app.get('/api/shares/:id/images/:image', (c) => {
  const share = one<{ public: number }>('SELECT public FROM shares WHERE id = ?', c.req.param('id'))
  if (!share?.public) return c.text('Not found', 404)
  const img = one<{ data: Uint8Array }>('SELECT data FROM share_images WHERE share_id = ? AND image_id = ?', c.req.param('id'), c.req.param('image'))
  if (!img) return c.text('Not found', 404)
  return c.body(Buffer.from(img.data), 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' })
})

app.post('/api/shares/:id/comments/public', async (c) => {
  const share = one<{ public: number }>('SELECT public FROM shares WHERE id = ?', c.req.param('id'))
  if (!share?.public) return c.json({ error: 'Not found' }, 404)
  const { stepId, author, text } = await c.req.json<{ stepId: string; author: string; text: string }>()
  if (typeof text !== 'string' || typeof author !== 'string' || typeof stepId !== 'string' || !text.trim() || !author.trim()) return c.json({ error: 'Name and comment are required.' }, 400)
  run('INSERT INTO comments (id, share_id, step_id, author, text, created_at) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), c.req.param('id'), stepId, `${String(author).slice(0, 60)} (guest)`, String(text).slice(0, 2000), Date.now())
  return c.json({ ok: true })
})

app.get('/guest/:slug', (c) => {
  const ws = one<{ name: string }>('SELECT name FROM workspaces WHERE slug = ?', c.req.param('slug'))
  if (!ws) return c.text('Not found', 404)
  return c.html(guestForm(c.req.param('slug'), ws.name, c.req.query('sent') === '1', nonce(c)))
})

app.post('/api/guest/:slug', async (c) => {
  const ws = one<{ id: string }>('SELECT id FROM workspaces WHERE slug = ?', c.req.param('slug'))
  if (!ws) return c.text('Not found', 404)
  const form = await c.req.parseBody()
  const title = String(form.title ?? '').trim().slice(0, 200)
  const description = String(form.description ?? '').trim().slice(0, 8000)
  if (!title || !description) return c.text('Title and details are required.', 400)
  let screenshot: string | undefined
  const file = form.screenshot
  if (file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) return c.text('Screenshots must be PNG or JPEG up to 5 MB.', 400)
    screenshot = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`
  }
  const data = { title, description, url: String(form.url ?? '').slice(0, 2000) || undefined, email: String(form.email ?? '').slice(0, 320) || undefined, browser: String(form.browser ?? '').slice(0, 300) || undefined, screenshot }
  run('INSERT INTO guest_reports (id, workspace_id, data, status, created_at) VALUES (?, ?, ?, ?, ?)', randomUUID(), ws.id, JSON.stringify(data), 'new', Date.now())
  return c.redirect(`/guest/${c.req.param('slug')}?sent=1`)
})

app.get('/invite/:code', (c) => {
  const inv = one<{ workspace_id: string; email: string }>('SELECT workspace_id, email FROM invites WHERE code = ? AND expires_at > ?', c.req.param('code'), Date.now())
  if (!inv) return c.html('<p style="font-family:system-ui;padding:40px">This invite has expired.</p>', 404)
  return c.html(
    `<p style="font-family:system-ui;padding:40px;max-width:560px;line-height:1.6">You were invited to a Tracewise workspace as <b>${escHtml(inv.email)}</b>.<br/>Open Tracewise → Settings → Team, set the server URL to <code>${escHtml(PUBLIC_URL)}</code>, choose “Create an account or accept an invite”, and paste this code:<br/><br/><code style="font-size:16px">${escHtml(c.req.param('code'))}</code></p>`,
  )
})

// ---------- Licensing ----------

/** License check-ins are public: accept only the expected string fields. */
async function checkIn(c: Context): Promise<license.CheckIn | null> {
  const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  if (!b || typeof b.key !== 'string' || typeof b.machineId !== 'string' || b.key.length > 4096 || b.machineId.length > 200) return null
  const opt = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined)
  return { key: b.key, machineId: b.machineId, version: opt(b.version, 40), os: opt(b.os, 120) }
}

app.post('/api/license/activate', async (c) => {
  const input = await checkIn(c)
  if (!input) return c.json({ status: 'unknown', message: 'Malformed request.' }, 400)
  const r = license.activate(input)
  return c.json(r, (r.httpStatus ?? (r.status === 'active' ? 200 : 403)) as 200)
})
app.post('/api/license/validate', async (c) => {
  const input = await checkIn(c)
  if (!input) return c.json({ status: 'unknown', message: 'Malformed request.' }, 400)
  const r = license.validate(input)
  return c.json(r, (r.status === 'unknown' ? 404 : 200) as 200)
})
app.post('/api/license/deactivate', async (c) => {
  const input = await checkIn(c)
  if (!input) return c.json({ status: 'unknown', message: 'Malformed request.' }, 400)
  return c.json(license.deactivate(input))
})

app.post('/api/license/issue', async (c) => {
  if (!adminToken(c)) return c.json({ error: 'Unauthorized' }, 401)
  const b = await c.req.json<{ email: string; edition: license.Edition; seats?: number; days?: number }>()
  if (typeof b.email !== 'string' || !['pro', 'team', 'enterprise'].includes(b.edition)) return c.json({ error: 'Give an email and an edition (pro, team or enterprise).' }, 400)
  const key = await license.issueLicense({ email: b.email, edition: b.edition, seats: b.seats ?? 1, exp: b.days ? Date.now() + b.days * 86_400_000 : null, source: 'admin' })
  return c.json({ key })
})
app.post('/api/license/:id/revoke', (c) => {
  if (!adminToken(c)) return c.json({ error: 'Unauthorized' }, 401)
  license.revoke(c.req.param('id'))
  return c.json({ ok: true })
})
app.get('/api/license/stats', (c) => (adminToken(c) ? c.json(license.stats()) : c.json({ error: 'Unauthorized' }, 401)))
app.get('/admin', (c) => c.html(adminPage(nonce(c))))

app.post('/api/webhooks/paddle', async (c) => {
  const raw = await c.req.text()
  if (!license.verifyPaddle(raw, c.req.header('paddle-signature'))) return c.json({ error: 'Bad signature' }, 401)
  return c.json({ result: await license.handlePaddle(JSON.parse(raw)) })
})
app.post('/api/webhooks/lemonsqueezy', async (c) => {
  const raw = await c.req.text()
  if (!license.verifyLemon(raw, c.req.header('x-signature'))) return c.json({ error: 'Bad signature' }, 401)
  return c.json({ result: await license.handleLemon(JSON.parse(raw)) })
})

// ---------- On-premises update mirror ----------

app.get('/updates/*', (c) => {
  if (!UPDATES_DIR) return c.text('Update mirror is not configured (set UPDATES_DIR).', 404)
  const rel = normalize(decodeURIComponent(c.req.path.replace(/^\/updates\//, '')))
  const file = join(UPDATES_DIR, rel)
  if (!file.startsWith(UPDATES_DIR + sep) || !existsSync(file) || !statSync(file).isFile()) return c.text('Not found', 404)
  const type = file.endsWith('.yml') ? 'text/yaml' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream'
  return c.body(readFileSync(file), 200, { 'content-type': type, 'x-content-type-options': 'nosniff' })
})

// Authenticated routes are mounted last so their middleware does not guard the public /api routes above.
app.route('/api', api)

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  serve({ fetch: app.fetch, port: PORT }, () => console.log(`Tracewise Team server on ${PUBLIC_URL} (port ${PORT})`))
}
