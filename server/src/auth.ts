import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Context, Next } from 'hono'
import { one } from './db.ts'

/**
 * Never fall back to a known secret: anyone could forge tokens. Without JWT_SECRET a random
 * one is used, so the server still runs for a trial, but every sign-in ends at restart.
 */
const SECRET = process.env.JWT_SECRET || randomBytes(32).toString('hex')
if (!process.env.JWT_SECRET) console.warn('JWT_SECRET is not set: using a random secret, so everyone is signed out when the server restarts. Set JWT_SECRET in production.')
if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) console.warn('JWT_SECRET is shorter than 32 characters. Use a long random value, for example: openssl rand -hex 32.')

export type Role = 'tester' | 'lead' | 'admin'

export interface Claims {
  sub: string
  ws: string
  exp: number
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')

export function sign(claims: Omit<Claims, 'exp'>, ttlSec = 60 * 60 * 24 * 30): string {
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) + ttlSec }))
  const sig = b64(createHmac('sha256', SECRET).update(`${head}.${body}`).digest())
  return `${head}.${body}.${sig}`
}

export function verify(token: string): Claims | null {
  const [head, body, sig, extra] = token.split('.')
  if (!head || !body || !sig || extra !== undefined) return null
  const want = createHmac('sha256', SECRET).update(`${head}.${body}`).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as { alg?: string }
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as Claims
    if (header.alg !== 'HS256' || typeof claims.sub !== 'string' || typeof claims.ws !== 'string' || typeof claims.exp !== 'number') return null
    return claims.exp > Date.now() / 1000 ? claims : null
  } catch {
    return null
  }
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 32).toString('base64')}`
}

export function checkPassword(pw: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const got = scryptSync(pw, Buffer.from(salt, 'base64'), 32)
  const want = Buffer.from(hash, 'base64')
  return got.length === want.length && timingSafeEqual(got, want)
}

export interface AuthVars {
  user: { id: string; email: string; name: string; role: Role }
  workspaceId: string
}

/** Bearer-token middleware; puts the user and their role in the context. */
export async function requireAuth(c: Context<{ Variables: AuthVars }>, next: Next) {
  const token = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const claims = token ? verify(token) : null
  if (!claims) return c.json({ error: 'Sign in again.' }, 401)
  const row = one<{ id: string; email: string; name: string; role: Role }>(
    'SELECT u.id, u.email, u.name, m.role FROM users u JOIN members m ON m.user_id = u.id WHERE u.id = ? AND m.workspace_id = ?',
    claims.sub,
    claims.ws,
  )
  if (!row) return c.json({ error: 'You are no longer a member of this workspace.' }, 401)
  c.set('user', row)
  c.set('workspaceId', claims.ws)
  await next()
}

export function requireRole(...roles: Role[]) {
  return async (c: Context<{ Variables: AuthVars }>, next: Next) => {
    if (!roles.includes(c.get('user').role)) return c.json({ error: `This needs the ${roles.join(' or ')} role.` }, 403)
    await next()
  }
}
