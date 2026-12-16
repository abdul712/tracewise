import { integration } from '@shared/integrations'
import type { IntegrationId } from '@shared/types'
import { getSecret } from '../secrets'
import { getSettings } from '../settings'

export class IntegrationError extends Error {}

export const integrationAccount = (id: IntegrationId) => `integration:${id}`

export interface Connection {
  values: Record<string, string>
  secret: string
}

/** Values and keychain secret for a connected integration, or a clear error. */
export function connection(id: IntegrationId): Connection {
  const def = integration(id)
  const state = getSettings().integrations[id]
  const secret = getSecret(integrationAccount(id)) ?? ''
  if (!state?.enabled || (def.secret && !secret)) throw new IntegrationError(`Connect ${def.name} in Settings → Integrations first.`)
  return { values: state.values ?? {}, secret }
}

export function isConnected(id: IntegrationId): boolean {
  try {
    connection(id)
    return true
  } catch {
    return false
  }
}

/** Best-effort error text from a JSON or plain response. */
export async function readError(res: Response, prefix: string): Promise<string> {
  let detail = ''
  try {
    const text = await res.text()
    try {
      const body = JSON.parse(text) as Record<string, unknown>
      const parts: string[] = []
      const push = (v: unknown) => {
        if (typeof v === 'string' && v) parts.push(v)
      }
      for (const m of (body.errorMessages as string[]) ?? []) push(m)
      const errors = body.errors
      if (Array.isArray(errors)) for (const e of errors) push(typeof e === 'string' ? e : (e as { message?: string }).message)
      else if (errors && typeof errors === 'object') for (const [k, v] of Object.entries(errors)) push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
      push(body.message)
      push(body.error_description)
      push(typeof body.error === 'string' ? body.error : (body.error as { message?: string })?.message)
      detail = parts.join('; ')
    } catch {
      detail = text.slice(0, 200)
    }
  } catch {
    /* no body */
  }
  if (res.status === 401 || res.status === 403) return `${prefix}: access denied (${res.status}). Check the token and its permissions.${detail ? ` ${detail}` : ''}`
  return `${prefix}: ${detail || `HTTP ${res.status}`}`
}

/** fetch + JSON with readable errors. */
export async function http<T>(prefix: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    throw new IntegrationError(`${prefix}: could not reach ${new URL(url).host} (${(err as Error).message})`)
  }
  if (!res.ok) throw new IntegrationError(await readError(res, prefix))
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export function basic(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`
}

export function trimSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

/** Similarity used for duplicate detection: token Jaccard with light stemming. */
export function similarity(a: string, b: string): number {
  const STOP = new Set(['the', 'a', 'an', 'is', 'on', 'in', 'of', 'to', 'and', 'or', 'for', 'when', 'after', 'with', 'returns', 'not', 'does'])
  const tokens = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/https?:\/\/\S+/g, ' ')
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 1 && !STOP.has(t))
        .map((t) => t.replace(/(ing|ed|es|s)$/, '')),
    )
  const A = tokens(a)
  const B = tokens(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const t of A) if (B.has(t)) inter++
  return inter / (A.size + B.size - inter)
}

/** The most distinctive words of a title, for tracker text search. */
export function searchTerms(title: string, max = 6): string[] {
  return [...new Set(title.replace(/https?:\/\/\S+/g, ' ').split(/[^A-Za-z0-9/._-]+/).filter((w) => w.length > 2))].slice(0, max)
}
