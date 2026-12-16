import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { DeepPartial } from '@shared/api'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { Settings } from '@shared/types'
import { applyPolicy } from './policy'
import { hasSecret, providerAccount } from './secrets'
import { userPath } from './vault'

let cache: Settings | null = null
const listeners = new Set<(s: Settings) => void>()

const file = () => userPath('settings.json')

/** Carry pre-0.2 settings forward (trackers list → integrations, script.language → framework). */
function migrate(s: Settings, stored: unknown): Settings {
  const old = stored as { trackers?: { kind: string; enabled: boolean; baseUrl?: string; email?: string; deployment?: string }[]; script?: { language?: string } }
  if (old.trackers) {
    for (const t of old.trackers) {
      if (s.integrations[t.kind as 'jira'] || !t.enabled) continue
      const values: Record<string, string> = {}
      if (t.baseUrl) values.baseUrl = t.baseUrl
      if (t.email) values.email = t.email
      if (t.deployment) values.deployment = t.deployment
      s.integrations[t.kind as 'jira'] = { enabled: true, values, hasSecret: false }
    }
    delete (s as unknown as { trackers?: unknown }).trackers
  }
  if (old.script?.language === 'javascript' && !('framework' in (old.script ?? {}))) s.script.framework = 'playwright-js'
  delete (s.script as unknown as { language?: unknown }).language
  return s
}

/** Keys whose value is replaced wholesale on update, so entries can be removed. */
const REPLACE_KEYS = new Set(['prompts', 'integrations', 'notifications'])

export function deepMerge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base
  if (Array.isArray(patch) || typeof patch !== 'object' || patch === null) return patch as T
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return patch as T
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    // Imported files and synced config are untrusted: never touch an object's prototype.
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
    out[k] = REPLACE_KEYS.has(k) ? v : deepMerge((base as Record<string, unknown>)[k], v)
  }
  return out as T
}

/** Refresh derived `hasKey`/`hasToken` flags from the keychain store. */
function withSecretFlags(s: Settings): Settings {
  return {
    ...s,
    ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, hasKey: hasSecret(providerAccount(p.id)) })) },
    integrations: Object.fromEntries(Object.entries(s.integrations).map(([id, st]) => [id, { ...st!, hasSecret: hasSecret(`integration:${id}`) }])),
    webhooks: s.webhooks.map((w) => ({ ...w, hasSecret: hasSecret(`webhook:${w.id}`) })),
  }
}

export function getSettings(): Settings {
  if (cache) return cache
  let stored: unknown = {}
  if (existsSync(file())) {
    try {
      stored = JSON.parse(readFileSync(file(), 'utf8'))
    } catch {
      stored = {}
    }
  }
  cache = applyPolicy(withSecretFlags(migrate(deepMerge(structuredClone(DEFAULT_SETTINGS), stored), stored)))
  return cache
}

export function updateSettings(patch: DeepPartial<Settings>): Settings {
  const next = applyPolicy(withSecretFlags(deepMerge(getSettings(), patch)))
  cache = next
  writeFileSync(file(), JSON.stringify(next, null, 2))
  for (const l of listeners) l(next)
  return next
}

export function replaceSettings(next: Settings): Settings {
  cache = null
  writeFileSync(file(), JSON.stringify(next, null, 2))
  const s = getSettings()
  for (const l of listeners) l(s)
  return s
}

export function onSettingsChange(listener: (s: Settings) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Settings as a shareable JSON document: secrets are never included. */
export function exportableSettings(): string {
  const s = getSettings()
  return JSON.stringify(
    {
      $schema: 'tracewise-settings/1',
      ...s,
      onboarded: undefined,
      tourSeen: undefined,
      ai: { ...s.ai, providers: s.ai.providers.map((p) => ({ ...p, hasKey: false })) },
      integrations: Object.fromEntries(Object.entries(s.integrations).map(([id, st]) => [id, { ...st!, hasSecret: false }])),
      webhooks: s.webhooks.map((w) => ({ ...w, hasSecret: false })),
    },
    null,
    2,
  )
}
