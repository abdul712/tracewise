import type { ModelInfo, ProviderConfig } from '@shared/types'
import * as db from '../db'
import { getSecret, providerAccount } from '../secrets'
import { getSettings } from '../settings'
import { createGateway } from './gateway'
import { createAdapter } from './providers'

const budgetListeners = new Set<(spent: number, budget: number) => void>()
export function onBudgetAlert(fn: (spent: number, budget: number) => void) {
  budgetListeners.add(fn)
}

/** Prices learned from live model lists (OpenRouter publishes them). */
const priceCache = new Map<string, [number, number]>()

export function adapterFor(p: ProviderConfig) {
  return createAdapter(p, getSecret(providerAccount(p.id)))
}

export async function listModels(p: ProviderConfig): Promise<ModelInfo[]> {
  const models = await adapterFor(p).listModels()
  for (const m of models) if (m.inputPrice !== undefined && m.outputPrice !== undefined) priceCache.set(`${p.id}:${m.id}`, [m.inputPrice, m.outputPrice])
  return models
}

export function monthStart(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime()
}

export function monthCost(): number {
  return db.usage.list(monthStart()).reduce((sum, u) => sum + (u.costUsd ?? 0), 0)
}

export const gateway = createGateway({
  onBudgetAlert: (spent, budget) => budgetListeners.forEach((l) => l(spent, budget)),
  settings: getSettings,
  adapter: adapterFor,
  recordUsage: (u) => db.usage.save(u),
  monthCost,
  price: (providerId, model) => priceCache.get(`${providerId}:${model}`),
})
