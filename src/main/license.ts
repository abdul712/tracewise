import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { hostname, networkInterfaces, platform, release } from 'node:os'
import { app } from 'electron'
import { EDITION_LABEL, FEATURES, hasFeature, PRICING_URL, type Feature } from '@shared/editions'
import type { Edition, LicenseInfo } from '@shared/types'
import { getSettings } from './settings'
import { readEncrypted, userPath, writeEncrypted } from './vault'

/**
 * Development public key. Production builds set MAIN_VITE_LICENSE_PUBLIC_KEY to the key
 * whose private half the license server holds (see server/README.md → Licensing).
 */
const DEV_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA4klTCIzD/l22NoBHKMZ24QYs0hMh6t8bbBdf9c1Zpj0=
-----END PUBLIC KEY-----`

const PUBLIC_KEY = import.meta.env.MAIN_VITE_LICENSE_PUBLIC_KEY || DEV_PUBLIC_KEY
const GRACE_MS = 7 * 24 * 60 * 60 * 1000
const TRIAL_MS = 14 * 24 * 60 * 60 * 1000

export interface LicensePayload {
  lid: string
  email: string
  edition: Exclude<Edition, 'community'>
  seats: number
  /** Expiry (ms since epoch) or null for perpetual. */
  exp: number | null
  iat: number
}

interface Stored {
  key?: string
  lastValidatedAt?: number
  revoked?: boolean
  serverMessage?: string
  trialStartedAt?: number
}

const file = () => userPath('license.bin')

function load(): Stored {
  if (!existsSync(file())) return {}
  try {
    return JSON.parse(readEncrypted(file()).toString('utf8')) as Stored
  } catch {
    return {}
  }
}

function save(s: Stored) {
  writeEncrypted(file(), Buffer.from(JSON.stringify(s)))
}

const b64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

/** Verify a `TW1.<payload>.<signature>` key offline with the embedded public key. */
export function parseLicenseKey(key: string, publicKey = PUBLIC_KEY): LicensePayload | null {
  const parts = key.trim().split('.')
  if (parts.length !== 3 || parts[0] !== 'TW1') return null
  try {
    const ok = verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey(publicKey), b64url(parts[2]))
    if (!ok) return null
    return JSON.parse(b64url(parts[1]).toString('utf8')) as LicensePayload
  } catch {
    return null
  }
}

/** Anonymous, stable machine id: a hash of host name, platform and the first hardware address. */
export function machineId(): string {
  const mac =
    Object.values(networkInterfaces())
      .flat()
      .find((i) => i && !i.internal && i.mac && i.mac !== '00:00:00:00:00:00')?.mac ?? ''
  return createHash('sha256').update(`${hostname()}|${platform()}|${mac}`).digest('hex').slice(0, 32)
}

export function licenseServer(): string {
  return (import.meta.env.MAIN_VITE_LICENSE_SERVER || getSettings().team.serverUrl || 'https://license.tracewise.app').replace(/\/+$/, '')
}

const devMode = () => !app.isPackaged && !process.env.TRACEWISE_LICENSE_ENFORCE

/** 'community' (public AGPL build) or 'pro' (commercial build with the private package). */
export const BUILD = import.meta.env.MAIN_VITE_BUILD ?? 'community'

const COMMUNITY_MESSAGE = `This is the free Community build. Paid features come with the Tracewise Pro app. See ${PRICING_URL}`

function requireProBuild() {
  if (BUILD === 'community') throw new Error(`License keys and trials unlock the Tracewise Pro app. Download it from ${PRICING_URL}, then add your key there.`)
}

/** Current license state, computed offline. */
export function licenseInfo(): LicenseInfo {
  const mid = machineId()
  if (BUILD === 'community') return { edition: 'community', status: 'none', build: 'community', machineId: mid, message: COMMUNITY_MESSAGE }
  return { ...proLicenseInfo(mid), build: 'pro' }
}

function proLicenseInfo(mid: string): LicenseInfo {
  if (devMode()) return { edition: 'enterprise', status: 'dev', machineId: mid, message: 'Development build: every edition is unlocked.' }
  const s = load()
  const now = Date.now()
  if (s.key) {
    const p = parseLicenseKey(s.key)
    if (!p) return { edition: 'community', status: 'none', machineId: mid, message: 'The stored license key is not valid.' }
    const base = { edition: p.edition, key: `${s.key.slice(0, 12)}…`, email: p.email, seats: p.seats, expiresAt: p.exp ?? undefined, lastValidatedAt: s.lastValidatedAt, machineId: mid }
    if (s.revoked) return { ...base, edition: 'community', status: 'revoked', message: s.serverMessage ?? 'This license was revoked.' }
    if (p.exp && p.exp < now) return { ...base, status: 'expired', message: 'Your subscription has ended. Renew to keep paid features.' }
    const since = now - (s.lastValidatedAt ?? 0)
    if (since > GRACE_MS) return { ...base, status: 'readonly', message: 'Tracewise could not reach the license server for 7 days. Connect to the internet to keep recording.' }
    if (since > 24 * 60 * 60 * 1000) return { ...base, status: 'grace', message: `Offline. ${Math.ceil((GRACE_MS - since) / 86_400_000)} days left before read-only mode.` }
    return { ...base, status: 'active' }
  }
  if (s.trialStartedAt) {
    const end = s.trialStartedAt + TRIAL_MS
    if (end > now) return { edition: 'pro', status: 'trial', trialEndsAt: end, machineId: mid, message: `${Math.ceil((end - now) / 86_400_000)} days left in your Pro trial.` }
    return { edition: 'community', status: 'expired', trialEndsAt: end, machineId: mid, message: 'Your Pro trial has ended.' }
  }
  return { edition: 'community', status: 'none', machineId: mid }
}

export function can(feature: Feature): boolean {
  return hasFeature(licenseInfo(), feature)
}

export function requireFeature(feature: Feature) {
  if (!can(feature)) {
    if (BUILD === 'community') throw new Error(`This needs Tracewise ${EDITION_LABEL[FEATURES[feature]]}. ${COMMUNITY_MESSAGE}`)
    throw new Error(`This needs Tracewise ${EDITION_LABEL[FEATURES[feature]]}. Start a trial or add a license key in Settings → License.`)
  }
}

export function startTrial(): LicenseInfo {
  requireProBuild()
  const s = load()
  if (s.trialStartedAt) throw new Error('The trial was already used on this computer.')
  save({ ...s, trialStartedAt: Date.now() })
  return licenseInfo()
}

async function call(path: string, body: Record<string, unknown>): Promise<{ status: string; message?: string }> {
  const res = await fetch(`${licenseServer()}/api/license/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, machineId: machineId(), version: app.getVersion(), os: `${platform()} ${release()}` }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as { status?: string; message?: string; error?: string }
  if (!res.ok) throw new Error(json.message ?? json.error ?? `License server returned ${res.status}`)
  return { status: json.status ?? 'active', message: json.message }
}

/** Bind a key to this machine (each key allows a set number of machines per seat). */
export async function activate(key: string): Promise<LicenseInfo> {
  requireProBuild()
  const trimmed = key.trim()
  if (!parseLicenseKey(trimmed)) throw new Error('That license key is not valid. Check that you copied all of it.')
  const r = await call('activate', { key: trimmed })
  if (r.status !== 'active') throw new Error(r.message ?? `Activation failed: ${r.status}`)
  save({ ...load(), key: trimmed, lastValidatedAt: Date.now(), revoked: false })
  return licenseInfo()
}

export async function deactivate(): Promise<LicenseInfo> {
  const s = load()
  if (s.key) await call('deactivate', { key: s.key }).catch(() => undefined)
  save({ trialStartedAt: s.trialStartedAt })
  return licenseInfo()
}

/** Online check at launch: refreshes the grace window, applies remote revocation. Also the usage check-in. */
export async function validateOnline(): Promise<LicenseInfo> {
  const s = load()
  if (!s.key || devMode() || BUILD === 'community') return licenseInfo()
  try {
    const r = await call('validate', { key: s.key })
    if (r.status === 'revoked') save({ ...s, revoked: true, serverMessage: r.message })
    else if (r.status === 'active') save({ ...s, revoked: false, lastValidatedAt: Date.now() })
  } catch {
    /* offline: the grace period applies */
  }
  return licenseInfo()
}
