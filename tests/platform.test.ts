import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', isPackaged: false, getVersion: () => '0.2.0' }, safeStorage: { isEncryptionAvailable: () => false } }))

const { hasFeature, isReadOnly } = await import('../src/shared/editions')
const { applyTemplate } = await import('../src/shared/defect')
const { similarity } = await import('../src/main/integrations/base')
const { applyPolicy } = await import('../src/main/policy')
const { traceIdFrom } = await import('../src/main/recorder/drivers/browser')
const { parseLicenseKey } = await import('../src/main/license')
const { compareVersions } = await import('../src/main/updater')
const { DEFAULT_SETTINGS } = await import('../src/shared/defaults')
const { session } = await import('./fixtures')

describe('editions', () => {
  it('unlocks by rank and blocks inactive licenses', () => {
    expect(hasFeature({ edition: 'pro', status: 'active' }, 'video')).toBe(true)
    expect(hasFeature({ edition: 'pro', status: 'active' }, 'dashboards')).toBe(false)
    expect(hasFeature({ edition: 'enterprise', status: 'grace' }, 'sso')).toBe(true)
    expect(hasFeature({ edition: 'team', status: 'readonly' }, 'templates')).toBe(false)
    expect(hasFeature({ edition: 'community', status: 'dev' }, 'sso')).toBe(true)
    expect(isReadOnly({ status: 'readonly' })).toBe(true)
  })
})

describe('defect templates', () => {
  it('applies prefix placeholders, sections, priority and custom fields', () => {
    const d = { title: 'Pay fails', summary: 's', stepsToReproduce: ['a'], expected: 'e', actual: 'x', severity: 'critical' as const, environment: 'env', rootCauseHint: 'r' }
    const t = applyTemplate(
      d,
      {
        id: 't',
        name: 'Web',
        titlePrefix: '[{session.build}]',
        sections: { summary: true, steps: true, expected: true, actual: true, environment: false, rootCause: false, observability: true },
        customFields: [{ field: 'Found in', value: '{metadata.tenant}' }],
        priorityMap: { critical: 'High' },
        labels: ['web'],
      },
      { ...session, metadata: { tenant: 'acme' } },
    )
    expect(t.draft.title).toBe('[1.4.2] Pay fails')
    expect(t.draft.environment).toBe('')
    expect(t.draft.rootCauseHint).toBeUndefined()
    expect(t.priority).toBe('High')
    expect(t.customFields).toEqual({ 'Found in': 'acme' })
  })
})

describe('duplicate similarity', () => {
  it('scores near-duplicates above unrelated issues', () => {
    expect(similarity('POST /api/orders returns 500 on checkout', 'Checkout: POST /api/orders returns 500')).toBeGreaterThan(0.5)
    expect(similarity('POST /api/orders returns 500', 'Typo on the about page')).toBe(0)
  })
})

describe('admin policy', () => {
  it('locks values over user settings', () => {
    const s = structuredClone(DEFAULT_SETTINGS)
    s.ai.providers = [{ id: 'a', kind: 'anthropic', label: 'A', enabled: true, hasKey: true, favorites: [] }]
    const out = applyPolicy(s, { localOnly: true, allowedProviders: ['ollama'], retentionDays: 30, proxy: 'http://p:8080' })
    expect(out.ai.localOnly).toBe(true)
    expect(out.ai.providers[0].enabled).toBe(false)
    expect(out.enterprise.retentionDays).toBe(30)
    expect(out.enterprise.proxy).toBe('http://p:8080')
  })
})

describe('observability', () => {
  it('reads W3C, Sentry and AWS trace ids', () => {
    expect(traceIdFrom({ traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' }).traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736')
    expect(traceIdFrom({ 'sentry-trace': 'abc123-def-1' }).traceId).toBe('abc123')
    expect(traceIdFrom({ 'x-amzn-trace-id': 'Root=1-5759e988-bd862e3fe1be46a994272793;Sampled=1' }).traceId).toBe('1-5759e988-bd862e3fe1be46a994272793')
    expect(traceIdFrom({ 'x-request-id': 'r1' }).requestId).toBe('r1')
  })
})

describe('licensing', () => {
  it('verifies keys signed the way the team server signs them, and rejects tampering', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const body = Buffer.from(JSON.stringify({ lid: 'l1', email: 'a@b.c', edition: 'team', seats: 3, exp: null, iat: 1 })).toString('base64url')
    const sig = sign(null, Buffer.from(`TW1.${body}`), privateKey).toString('base64url')
    const pem = publicKey.export({ type: 'spki', format: 'pem' }) as string
    expect(parseLicenseKey(`TW1.${body}.${sig}`, pem)?.edition).toBe('team')
    const forged = Buffer.from(JSON.stringify({ lid: 'l1', email: 'a@b.c', edition: 'enterprise', seats: 99, exp: null, iat: 1 })).toString('base64url')
    expect(parseLicenseKey(`TW1.${forged}.${sig}`, pem)).toBeNull()
    expect(parseLicenseKey('nonsense', pem)).toBeNull()
  })
  it('compares versions for the minimum-version cutoff', () => {
    expect(compareVersions('0.2.0', '0.10.0')).toBe(-1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.2.0-beta.1', '1.1.9')).toBe(1)
  })
})
