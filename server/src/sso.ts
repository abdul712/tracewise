import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { SAML } from '@node-saml/node-saml'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { sign } from './auth.ts'
import { one, run } from './db.ts'

export interface SsoConfig {
  type: 'oidc' | 'saml'
  /** OIDC */
  issuer?: string
  clientId?: string
  clientSecret?: string
  /** SAML */
  entryPoint?: string
  idpCert?: string
  spEntityId?: string
}

const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 8787}`).replace(/\/+$/, '')

interface Pending {
  workspaceId: string
  redirect: string
  appState: string
  verifier?: string
  nonce?: string
  at: number
}

const pending = new Map<string, Pending>()

/** Only the desktop app's deep link (or a loopback page in development) may receive tokens. */
export function allowedRedirect(url: string): boolean {
  return url.startsWith('tracewise://') || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)
}

function prune() {
  for (const [k, v] of pending) if (Date.now() - v.at > 10 * 60_000) pending.delete(k)
}

async function discovery(issuer: string) {
  const res = await fetch(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`)
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`)
  return (await res.json()) as { authorization_endpoint: string; token_endpoint: string; jwks_uri: string; issuer: string }
}

function saml(cfg: SsoConfig) {
  return new SAML({
    callbackUrl: `${PUBLIC_URL}/api/auth/saml/acs`,
    entryPoint: cfg.entryPoint!,
    issuer: cfg.spEntityId || `${PUBLIC_URL}/saml`,
    idpCert: cfg.idpCert!,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
  })
}

/** Begin sign-in: returns the IdP URL to redirect the browser to. */
export async function startSso(workspaceSlug: string, appState: string, redirect: string): Promise<string> {
  prune()
  if (!allowedRedirect(redirect)) throw new Error('Redirect not allowed.')
  const ws = one<{ id: string; sso: string | null }>('SELECT id, sso FROM workspaces WHERE slug = ?', workspaceSlug)
  if (!ws?.sso) throw new Error('Single sign-on is not configured for this workspace.')
  const cfg = JSON.parse(ws.sso) as SsoConfig
  const id = randomUUID()
  if (cfg.type === 'saml') {
    pending.set(id, { workspaceId: ws.id, redirect, appState, at: Date.now() })
    return saml(cfg).getAuthorizeUrlAsync(id, undefined, {})
  }
  const meta = await discovery(cfg.issuer!)
  const verifier = randomBytes(32).toString('base64url')
  const nonce = randomBytes(16).toString('base64url')
  pending.set(id, { workspaceId: ws.id, redirect, appState, verifier, nonce, at: Date.now() })
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId!,
    redirect_uri: `${PUBLIC_URL}/api/auth/oidc/callback`,
    scope: 'openid email profile',
    state: id,
    nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })
  return `${meta.authorization_endpoint}?${q}`
}

/**
 * Find or create the user (just-in-time provisioning as a tester), then issue a token.
 * A workspace's identity provider is trusted for that workspace only: it may sign in its
 * own members and create new accounts, but never take over an account that belongs to
 * other workspaces (an admin who controls an IdP could otherwise assert anyone's email).
 */
function finish(p: Pending, email: string, name: string): string {
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('The identity provider did not return a valid email address.')
  let user = one<{ id: string }>('SELECT id FROM users WHERE email = ?', email.toLowerCase())
  if (user && !one('SELECT 1 FROM members WHERE user_id = ? AND workspace_id = ?', user.id, p.workspaceId)) {
    throw new Error('This email already has a Tracewise account in another workspace, so it cannot sign in through this workspace\'s single sign-on.')
  }
  if (!user) {
    user = { id: randomUUID() }
    run('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)', user.id, email.toLowerCase(), name || email, Date.now())
  }
  run('INSERT OR IGNORE INTO members (workspace_id, user_id, role) VALUES (?, ?, ?)', p.workspaceId, user.id, 'tester')
  const token = sign({ sub: user.id, ws: p.workspaceId })
  return `${p.redirect}${p.redirect.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}&state=${encodeURIComponent(p.appState)}`
}

export async function oidcCallback(state: string, code: string): Promise<string> {
  const p = pending.get(state)
  if (!p) throw new Error('This sign-in link expired. Start again from Tracewise.')
  pending.delete(state)
  const ws = one<{ sso: string }>('SELECT sso FROM workspaces WHERE id = ?', p.workspaceId)!
  const cfg = JSON.parse(ws.sso) as SsoConfig
  const meta = await discovery(cfg.issuer!)
  const res = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: `${PUBLIC_URL}/api/auth/oidc/callback`, client_id: cfg.clientId!, client_secret: cfg.clientSecret ?? '', code_verifier: p.verifier! }),
  })
  if (!res.ok) throw new Error(`Token exchange failed (${res.status})`)
  const tokens = (await res.json()) as { id_token: string }
  const { payload } = await jwtVerify(tokens.id_token, createRemoteJWKSet(new URL(meta.jwks_uri)), { issuer: meta.issuer, audience: cfg.clientId })
  if (payload.nonce !== p.nonce) throw new Error('Sign-in failed the nonce check.')
  if (payload.email_verified === false) throw new Error('The identity provider has not verified this email address.')
  const email = String(payload.email ?? '')
  if (!email) throw new Error('The identity provider did not return an email address.')
  return finish(p, email, String(payload.name ?? payload.preferred_username ?? email))
}

export async function samlAcs(body: Record<string, string>): Promise<string> {
  const p = pending.get(body.RelayState)
  if (!p) throw new Error('This sign-in link expired. Start again from Tracewise.')
  pending.delete(body.RelayState)
  const ws = one<{ sso: string }>('SELECT sso FROM workspaces WHERE id = ?', p.workspaceId)!
  const { profile } = await saml(JSON.parse(ws.sso) as SsoConfig).validatePostResponseAsync(body)
  if (!profile) throw new Error('The SAML response had no profile.')
  const email = String(profile.email ?? profile.mail ?? profile['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'] ?? profile.nameID ?? '')
  const name = String(profile.displayName ?? profile['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] ?? email)
  return finish(p, email, name)
}
