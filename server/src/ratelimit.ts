import type { Context, Next } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'

/**
 * Fixed-window rate limit per client address, in memory (one server process).
 * Behind a reverse proxy set TRUST_PROXY=true so X-Forwarded-For is used; otherwise the
 * header is ignored, because a client could set it to anything.
 */
function clientIp(c: Context): string {
  if (process.env.TRUST_PROXY === 'true') {
    const fwd = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
    if (fwd) return fwd
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

export function rateLimit(name: string, max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>()
  return async (c: Context, next: Next) => {
    const now = Date.now()
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
    const key = clientIp(c)
    const h = hits.get(key)
    if (!h || h.reset <= now) hits.set(key, { n: 1, reset: now + windowMs })
    else if (++h.n > max) {
      c.header('retry-after', String(Math.ceil((h.reset - now) / 1000)))
      return c.json({ error: `Too many ${name} requests. Try again later.` }, 429)
    }
    await next()
  }
}
