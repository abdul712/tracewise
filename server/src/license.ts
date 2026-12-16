import { createHmac, createPrivateKey, randomUUID, sign as edSign, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import { all, one, run } from './db.ts'

export type Edition = 'pro' | 'team' | 'enterprise'
const MACHINES_PER_SEAT = Number(process.env.MACHINES_PER_SEAT ?? 3)

function privateKey() {
  const pem = process.env.LICENSE_PRIVATE_KEY ?? (process.env.LICENSE_PRIVATE_KEY_FILE ? readFileSync(process.env.LICENSE_PRIVATE_KEY_FILE, 'utf8') : '')
  if (!pem) throw new Error('Set LICENSE_PRIVATE_KEY or LICENSE_PRIVATE_KEY_FILE to issue licenses.')
  return createPrivateKey(pem)
}

/** `TW1.<payload>.<Ed25519 signature>`; the desktop app verifies it offline with the public key. */
export function signLicense(payload: { lid: string; email: string; edition: Edition; seats: number; exp: number | null }): string {
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() })).toString('base64url')
  const sig = edSign(null, Buffer.from(`TW1.${body}`), privateKey()).toString('base64url')
  return `TW1.${body}.${sig}`
}

export async function issueLicense(input: { email: string; edition: Edition; seats: number; exp: number | null; source?: string; orderId?: string }): Promise<string> {
  const lid = randomUUID()
  const key = signLicense({ lid, email: input.email, edition: input.edition, seats: input.seats, exp: input.exp })
  run('INSERT INTO licenses (id, key, email, edition, seats, exp, status, source, order_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', lid, key, input.email, input.edition, input.seats, input.exp, 'active', input.source ?? 'manual', input.orderId ?? null, Date.now())
  await emailLicense(input.email, key, input.edition).catch((err) => console.warn(`License email failed: ${(err as Error).message}`))
  return key
}

async function emailLicense(to: string, key: string, edition: string) {
  if (!process.env.SMTP_HOST) return
  const port = Number(process.env.SMTP_PORT ?? 587)
  const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined })
  await t.sendMail({
    from: process.env.SMTP_FROM ?? 'licenses@tracewise.app',
    to,
    subject: `Your Tracewise ${edition} license`,
    text: `Thank you for choosing Tracewise ${edition}.\n\nOpen Tracewise → Settings → License and paste this key:\n\n${key}\n\nEach seat can be active on ${MACHINES_PER_SEAT} computers. Deactivate a computer in Settings → License to move the key.\n`,
  })
}

interface LicenseRow {
  id: string
  key: string
  email: string
  edition: Edition
  seats: number
  exp: number | null
  status: string
}

function find(key: string) {
  return one<LicenseRow>('SELECT * FROM licenses WHERE key = ?', key.trim())
}

export interface CheckIn {
  key: string
  machineId: string
  version?: string
  os?: string
}

type Result = { status: 'active' | 'revoked' | 'expired' | 'over_limit' | 'unknown'; message?: string; httpStatus?: number }

function state(lic: LicenseRow | undefined): Result | null {
  if (!lic) return { status: 'unknown', message: 'This license key is not recognised.', httpStatus: 404 }
  if (lic.status === 'revoked') return { status: 'revoked', message: 'This license was revoked. Contact support if this is a mistake.' }
  if (lic.exp && lic.exp < Date.now()) return { status: 'expired', message: 'This subscription has ended.' }
  return null
}

export function activate(c: CheckIn): Result {
  const lic = find(c.key)
  const bad = state(lic)
  if (bad) return bad
  const existing = one('SELECT 1 FROM activations WHERE license_id = ? AND machine_id = ? AND active = 1', lic!.id, c.machineId)
  if (!existing) {
    const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM activations WHERE license_id = ? AND active = 1', lic!.id)!.n
    const limit = lic!.seats * MACHINES_PER_SEAT
    if (n >= limit) return { status: 'over_limit', message: `This key is active on ${n} computers (limit ${limit}). Deactivate one in Tracewise → Settings → License first.`, httpStatus: 409 }
  }
  const now = Date.now()
  run(
    `INSERT INTO activations (license_id, machine_id, version, os, active, first_seen, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(license_id, machine_id) DO UPDATE SET active = 1, version = excluded.version, os = excluded.os, last_seen = excluded.last_seen`,
    lic!.id,
    c.machineId,
    c.version ?? null,
    c.os ?? null,
    now,
    now,
  )
  return { status: 'active' }
}

/** Launch-time check-in: also the usage record (key, anonymous machine id, version, OS). */
export function validate(c: CheckIn): Result {
  const lic = find(c.key)
  const bad = state(lic)
  if (bad) return bad
  const act = one('SELECT active FROM activations WHERE license_id = ? AND machine_id = ?', lic!.id, c.machineId) as { active: number } | undefined
  if (!act || !act.active) return activate(c)
  run('UPDATE activations SET last_seen = ?, version = ?, os = ? WHERE license_id = ? AND machine_id = ?', Date.now(), c.version ?? null, c.os ?? null, lic!.id, c.machineId)
  return { status: 'active' }
}

export function deactivate(c: CheckIn): Result {
  const lic = find(c.key)
  if (!lic) return { status: 'unknown', httpStatus: 404 }
  run('UPDATE activations SET active = 0 WHERE license_id = ? AND machine_id = ?', lic.id, c.machineId)
  return { status: 'active' }
}

export function revoke(licenseId: string) {
  run("UPDATE licenses SET status = 'revoked' WHERE id = ?", licenseId)
}

export function stats() {
  const since = Date.now() - 30 * 86_400_000
  return {
    licenses: all('SELECT edition, status, COUNT(*) AS count FROM licenses GROUP BY edition, status'),
    activeMachines30d: one<{ n: number }>('SELECT COUNT(*) AS n FROM activations WHERE active = 1 AND last_seen >= ?', since)!.n,
    versions: all('SELECT version, COUNT(*) AS count FROM activations WHERE active = 1 AND last_seen >= ? GROUP BY version ORDER BY count DESC', since),
    os: all("SELECT substr(os, 1, instr(os || ' ', ' ') - 1) AS os, COUNT(*) AS count FROM activations WHERE active = 1 AND last_seen >= ? GROUP BY 1", since),
    churned30d: one<{ n: number }>("SELECT COUNT(*) AS n FROM licenses WHERE (status = 'revoked' OR (exp IS NOT NULL AND exp < ?)) AND (exp IS NULL OR exp >= ?)", Date.now(), since)!.n,
    recent: all('SELECT id, email, edition, seats, exp, status, source, created_at FROM licenses ORDER BY created_at DESC LIMIT 50'),
  }
}

// ---------- Payment webhooks ----------

function editionFrom(text: string): Edition {
  const map = process.env.PRODUCT_MAP ? (JSON.parse(process.env.PRODUCT_MAP) as Record<string, Edition>) : {}
  if (map[text]) return map[text]
  const t = text.toLowerCase()
  return t.includes('enterprise') ? 'enterprise' : t.includes('team') ? 'team' : 'pro'
}

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Paddle Billing: `Paddle-Signature: ts=…;h1=…`, HMAC-SHA256 of `${ts}:${body}`. */
export function verifyPaddle(raw: string, header: string | undefined): boolean {
  const secret = process.env.PADDLE_WEBHOOK_SECRET
  if (!secret || !header) return false
  const parts = Object.fromEntries(header.split(';').map((p) => p.split('=') as [string, string]))
  if (!parts.ts || !parts.h1) return false
  if (Math.abs(Date.now() / 1000 - Number(parts.ts)) > 300) return false
  return safeEqual(createHmac('sha256', secret).update(`${parts.ts}:${raw}`).digest('hex'), parts.h1)
}

/** Lemon Squeezy: `X-Signature` = hex HMAC-SHA256 of the raw body. */
export function verifyLemon(raw: string, header: string | undefined): boolean {
  const secret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET
  if (!secret || !header) return false
  return safeEqual(createHmac('sha256', secret).update(raw).digest('hex'), header)
}

export async function handlePaddle(event: { event_type: string; data: Record<string, unknown> }) {
  const d = event.data as { id: string; subscription_id?: string; custom_data?: Record<string, string>; items?: { quantity: number; price?: { description?: string; product_id?: string } }[]; current_billing_period?: { ends_at?: string }; scheduled_change?: { effective_at?: string } }
  if (event.event_type === 'transaction.completed') {
    const email = d.custom_data?.email
    if (!email) return 'skipped: pass custom_data.email at checkout'
    const item = d.items?.[0]
    const order = d.subscription_id ?? d.id
    if (one('SELECT 1 FROM licenses WHERE order_id = ?', order)) return 'duplicate'
    const exp = d.current_billing_period?.ends_at ? Date.parse(d.current_billing_period.ends_at) + 7 * 86_400_000 : null
    await issueLicense({ email, edition: editionFrom(d.custom_data?.edition ?? item?.price?.description ?? ''), seats: item?.quantity ?? 1, exp, source: 'paddle', orderId: order })
    return 'issued'
  }
  if (event.event_type === 'subscription.updated' || event.event_type === 'subscription.activated') {
    const ends = d.current_billing_period?.ends_at
    if (ends) run('UPDATE licenses SET exp = ? WHERE order_id = ?', Date.parse(ends) + 7 * 86_400_000, d.id)
    return 'renewed'
  }
  if (event.event_type === 'subscription.canceled') {
    run('UPDATE licenses SET exp = ? WHERE order_id = ?', Date.parse(d.scheduled_change?.effective_at ?? new Date().toISOString()), d.id)
    return 'canceled'
  }
  if (event.event_type === 'adjustment.created') {
    run("UPDATE licenses SET status = 'revoked' WHERE order_id = ?", (d as { transaction_id?: string }).transaction_id ?? '')
    return 'refunded'
  }
  return 'ignored'
}

export async function handleLemon(event: { meta: { event_name: string; custom_data?: Record<string, string> }; data: { id: string; attributes: Record<string, unknown> } }) {
  const a = event.data.attributes as { user_email?: string; first_order_item?: { variant_name?: string; product_name?: string; quantity?: number }; variant_name?: string; renews_at?: string; ends_at?: string; order_id?: number; quantity?: number }
  switch (event.meta.event_name) {
    case 'subscription_created':
    case 'order_created': {
      const order = String(event.meta.event_name === 'order_created' ? event.data.id : (a.order_id ?? event.data.id))
      if (one('SELECT 1 FROM licenses WHERE order_id = ? OR order_id = ?', order, event.data.id)) return 'duplicate'
      const email = event.meta.custom_data?.email ?? a.user_email
      if (!email) return 'skipped'
      const name = a.first_order_item?.variant_name ?? a.variant_name ?? a.first_order_item?.product_name ?? ''
      await issueLicense({ email, edition: editionFrom(event.meta.custom_data?.edition ?? name), seats: a.first_order_item?.quantity ?? a.quantity ?? 1, exp: a.renews_at ? Date.parse(a.renews_at) + 7 * 86_400_000 : null, source: 'lemonsqueezy', orderId: event.data.id })
      return 'issued'
    }
    case 'subscription_updated':
    case 'subscription_payment_success':
      if (a.renews_at) run('UPDATE licenses SET exp = ? WHERE order_id = ?', Date.parse(a.renews_at) + 7 * 86_400_000, event.data.id)
      return 'renewed'
    case 'subscription_cancelled':
    case 'subscription_expired':
      run('UPDATE licenses SET exp = ? WHERE order_id = ?', Date.parse(a.ends_at ?? new Date().toISOString()), event.data.id)
      return 'ended'
    case 'order_refunded':
      run("UPDATE licenses SET status = 'revoked' WHERE order_id = ?", event.data.id)
      return 'refunded'
    default:
      return 'ignored'
  }
}
