import { randomUUID } from 'node:crypto'
import { hostname, userInfo } from 'node:os'
import { getSettings } from './settings'
import * as db from './db'

/** Who did it: the team identity, the profile name, or the OS user. */
export function actor(): string {
  const s = getSettings()
  if (s.team.user) return `${s.team.user.name} <${s.team.user.email}>`
  if (s.profile.name) return s.profile.email ? `${s.profile.name} <${s.profile.email}>` : s.profile.name
  try {
    return `${userInfo().username}@${hostname()}`
  } catch {
    return 'unknown'
  }
}

let forward: ((e: ReturnType<typeof record>) => void) | null = null

/** Team server forwarding is set by the team client once signed in. */
export function setAuditForwarder(fn: typeof forward) {
  forward = fn
}

/** Compliance log: who exported, filed or shared what, and where. Kept locally and sent to the team server. */
export function record(action: string, target: string, detail?: string) {
  const entry = { id: randomUUID(), at: Date.now(), actor: actor(), action, target, detail }
  db.audit.add(entry)
  forward?.(entry)
  return entry
}

export function auditCsv(since = 0): string {
  const esc = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`
  const rows = db.audit.list(since).map((e) => [new Date(e.at).toISOString(), e.actor, e.action, e.target, e.detail ?? ''].map(esc).join(','))
  return ['Time,Actor,Action,Target,Detail', ...rows].join('\n')
}
