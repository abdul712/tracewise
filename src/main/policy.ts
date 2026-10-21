import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Policy, Settings } from '@shared/types'

/** Where IT can push a policy file. TRACEWISE_POLICY overrides for testing. */
export function policyPaths(): string[] {
  if (process.env.TRACEWISE_POLICY) return [process.env.TRACEWISE_POLICY]
  if (process.platform === 'win32') return [join(process.env.ProgramData ?? 'C:\\ProgramData', 'Tracewise', 'policy.json')]
  if (process.platform === 'darwin') return ['/Library/Application Support/Tracewise/policy.json']
  return ['/etc/tracewise/policy.json']
}

let cached: Policy | null | undefined

/** The admin policy, or null when none is installed. Read once per launch. */
export function getPolicy(): Policy | null {
  if (cached !== undefined) return cached
  cached = null
  for (const p of policyPaths()) {
    if (!existsSync(p)) continue
    try {
      cached = { ...(JSON.parse(readFileSync(p, 'utf8')) as Policy), source: p }
    } catch {
      cached = null
    }
    break
  }
  return cached
}

/** Apply locked values on top of user settings. The user cannot change a locked key. */
export function applyPolicy(s: Settings, p: Policy | null = getPolicy()): Settings {
  if (!p) return s
  const out: Settings = structuredClone(s)
  if (p.localOnly !== undefined) out.ai.localOnly = p.localOnly
  if (p.allowedProviders) out.ai.providers = out.ai.providers.map((x) => ({ ...x, enabled: x.enabled && p.allowedProviders!.includes(x.kind) }))
  if (p.analytics !== undefined) out.privacy.analytics = p.analytics
  if (p.crashReports !== undefined) out.privacy.crashReports = p.crashReports
  if (p.updateServerUrl !== undefined) out.enterprise.updateServerUrl = p.updateServerUrl
  if (p.updateChannel) out.updates.channel = p.updateChannel
  if (p.proxy !== undefined) out.enterprise.proxy = p.proxy
  if (p.retentionDays !== undefined) out.enterprise.retentionDays = p.retentionDays
  if (p.teamServerUrl !== undefined) out.team.serverUrl = p.teamServerUrl
  if (p.allowedTrackers) {
    for (const [id, st] of Object.entries(out.integrations)) {
      if (st && ['jira', 'github', 'linear', 'azuredevops', 'gitlab', 'youtrack', 'clickup', 'asana'].includes(id) && !p.allowedTrackers.includes(id as never)) st.enabled = false
    }
  }
  return out
}
