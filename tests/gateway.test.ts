import { describe, expect, it, vi } from 'vitest'
import { createGateway, parseJsonReply } from '../src/main/ai/gateway'
import { ProviderError, type ProviderAdapter } from '../src/main/ai/providers'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { ProviderConfig, Settings, UsageRecord } from '../src/shared/types'

vi.mock('electron', () => ({}))

const providers: ProviderConfig[] = [
  { id: 'a', kind: 'anthropic', label: 'Claude', enabled: true, hasKey: true, favorites: [] },
  { id: 'o', kind: 'openrouter', label: 'OpenRouter', enabled: true, hasKey: true, favorites: [] },
  { id: 'l', kind: 'ollama', label: 'Ollama', enabled: true, hasKey: false, favorites: [] },
]

function settingsWith(patch: Partial<Settings['ai']> = {}): Settings {
  const s = structuredClone(DEFAULT_SETTINGS)
  s.ai = {
    ...s.ai,
    providers,
    routes: {
      ...s.ai.routes,
      defect: { ...s.ai.routes.defect, primary: { providerId: 'a', model: 'claude-opus-5-5' }, fallbacks: [{ providerId: 'o', model: 'x/y' }, { providerId: 'l', model: 'llama' }] },
    },
    ...patch,
  }
  return s
}

function setup(settings: Settings, behaviour: Record<string, () => Promise<{ text: string; inputTokens: number; outputTokens: number }>>, spent = 0) {
  const usage: UsageRecord[] = []
  const seen: { id: string; text: string }[] = []
  const gw = createGateway({
    settings: () => settings,
    adapter: (p): ProviderAdapter => ({
      complete: async (req) => {
        seen.push({ id: p.id, text: req.content.map((c) => (c.type === 'text' ? c.text : '')).join('') })
        return behaviour[p.id]()
      },
      listModels: async () => [],
    }),
    recordUsage: (u) => usage.push(u),
    monthCost: () => spent,
  })
  return { gw, usage, seen }
}

const ok = (text: string) => async () => ({ text, inputTokens: 1_000_000, outputTokens: 100_000 })
const fail = (status: number) => async () => {
  throw new ProviderError(`HTTP ${status}`, status)
}

describe('AI gateway', () => {
  it('uses the primary model and records cost', async () => {
    const { gw, usage } = setup(settingsWith(), { a: ok('hello') })
    const res = await gw.run('defect', [{ type: 'text', text: 'x' }])
    expect(res.text).toBe('hello')
    expect(usage[0].costUsd).toBeCloseTo(4 + 2)
  })

  it('falls back down the chain on rate limits', async () => {
    const { gw } = setup(settingsWith(), { a: fail(429), o: fail(500), l: ok('local answer') })
    const res = await gw.run('defect', [{ type: 'text', text: 'x' }])
    expect(res.providerId).toBe('l')
    expect(res.attempts.map((a) => a.providerId)).toEqual(['a', 'o'])
  })

  it('redacts secrets before sending', async () => {
    const { gw, seen } = setup(settingsWith(), { a: ok('ok') })
    await gw.run('defect', [{ type: 'text', text: 'Bearer abcdefghijklmnop and pw hunter22' }], { secrets: ['hunter22'] })
    expect(seen[0].text).toBe('Bearer [REDACTED] and pw [REDACTED]')
  })

  it('only uses local providers in local-only mode', async () => {
    const { gw, seen } = setup(settingsWith({ localOnly: true }), { a: ok('cloud'), o: ok('cloud'), l: ok('local') })
    const res = await gw.run('defect', [{ type: 'text', text: 'x' }])
    expect(res.text).toBe('local')
    expect(seen.map((s) => s.id)).toEqual(['l'])
  })

  it('skips paid providers once the monthly budget is spent', async () => {
    const { gw } = setup(settingsWith({ monthlyBudgetUsd: 5 }), { a: ok('cloud'), o: ok('cloud'), l: ok('local') }, 5)
    expect((await gw.run('defect', [{ type: 'text', text: 'x' }])).providerId).toBe('l')
  })

  it('explains when no model is configured', async () => {
    const { gw } = setup(settingsWith(), {})
    await expect(gw.run('script', [{ type: 'text', text: 'x' }])).rejects.toThrow('No AI model is set for this task')
  })
})

describe('parseJsonReply', () => {
  it('handles fences and surrounding prose', () => {
    expect(parseJsonReply('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJsonReply('Here you go: {"a":2} thanks')).toEqual({ a: 2 })
  })
})
