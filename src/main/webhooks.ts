import { createHmac } from 'node:crypto'
import { redactDeep } from '@shared/redact'
import { getSecret } from './secrets'
import { getSettings } from './settings'
import { bus, type DomainEvents } from './events'

/** Signature header for receivers: HMAC-SHA256 of the raw body with the webhook secret. */
export function sign(body: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

export async function deliver(url: string, event: string, payload: unknown, secret: string | null): Promise<number> {
  const body = JSON.stringify({ event, at: new Date().toISOString(), data: payload })
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'Tracewise-Webhook/1', 'x-tracewise-event': event }
  if (secret) headers['x-tracewise-signature'] = sign(body, secret)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) })
      if (res.status < 500) return res.status
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
  }
  return 0
}

/** Outbound webhooks: every configured URL receives the events it subscribed to. */
export function startWebhooks() {
  bus.on('*', (name: keyof DomainEvents, raw: unknown) => {
    const hooks = getSettings().webhooks.filter((w) => w.enabled)
    if (!hooks.length) return
    // Webhooks leave the machine: apply the same redaction as exports and AI requests.
    const payload = redactDeep(raw, { rules: getSettings().masking })
    for (const w of hooks) {
      if (!w.enabled) continue
      const events = w.events as string[]
      if (!events.includes('*') && !events.includes(name)) continue
      void deliver(w.url, name, payload, w.hasSecret ? getSecret(`webhook:${w.id}`) : null)
    }
  })
}
