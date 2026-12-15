import type { Edition, LicenseInfo } from './types'

/**
 * Feature → minimum edition, following the spec's edition table.
 * Community is fully usable on its own; nothing released as Community moves to paid.
 */
export const FEATURES = {
  // Pro
  video: 'pro',
  instantReplay: 'pro',
  voiceNotes: 'pro',
  voiceAgent: 'pro',
  handsFree: 'pro',
  realtimeVoice: 'pro',
  duplicates: 'pro',
  pageObjects: 'pro',
  replay: 'pro',
  exportAll: 'pro',
  testManagement: 'pro',
  extraTrackers: 'pro',
  frameworks: 'pro',
  pullRequests: 'pro',
  screenMode: 'pro',
  suites: 'pro',
  observability: 'pro',
  email: 'pro',
  // Team
  templates: 'team',
  dashboards: 'team',
  twoWaySync: 'team',
  messaging: 'team',
  roles: 'team',
  sharing: 'team',
  docs: 'team',
  teamWorkspace: 'team',
  // Enterprise
  sso: 'enterprise',
  audit: 'enterprise',
  policy: 'enterprise',
  onPremUpdates: 'enterprise',
  selfHealing: 'enterprise',
  fixVerification: 'enterprise',
} as const satisfies Record<string, Exclude<Edition, 'community'>>

export type Feature = keyof typeof FEATURES

/** Where the Community build sends people for Tracewise Pro. */
export const PRICING_URL = 'https://tracewise.app/pricing'

/** Plans and prices. The website (website/pricing.html) shows the same values. */
export const PLANS: Record<Edition, { price: string; note: string }> = {
  community: { price: 'Free', note: 'Open source (AGPL-3.0). No account, no limits.' },
  pro: { price: '$99 per user per year', note: 'Or $299 once for a lifetime license. Up to 3 devices per user.' },
  team: { price: '$199 per user per year', note: 'Pro, plus the self-hosted team server. Up to 3 devices per user.' },
  enterprise: { price: 'Custom annual contract', note: 'Team, plus SSO, audit, policy and on-premises updates.' },
}

/** Refund window for paid plans, in days. */
export const REFUND_DAYS = 14

const RANK: Record<Edition, number> = { community: 0, pro: 1, team: 2, enterprise: 3 }

export const EDITION_LABEL: Record<Edition, string> = { community: 'Community', pro: 'Pro', team: 'Team', enterprise: 'Enterprise' }

/** Whether a license unlocks a feature. Read-only and revoked licenses unlock nothing beyond Community. */
export function hasFeature(license: Pick<LicenseInfo, 'edition' | 'status' | 'build'>, feature: Feature): boolean {
  if (license.build === 'community') return false
  if (license.status === 'dev') return true
  if (!['active', 'trial', 'grace'].includes(license.status)) return false
  return RANK[license.edition] >= RANK[FEATURES[feature]]
}

export function requiredEdition(feature: Feature): Edition {
  return FEATURES[feature]
}

/** Read-only mode (offline grace expired): recording and filing stop, viewing and exporting keep working. */
export function isReadOnly(license: Pick<LicenseInfo, 'status'>): boolean {
  return license.status === 'readonly'
}
