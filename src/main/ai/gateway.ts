import { randomUUID } from 'node:crypto'
import { DEFAULT_PROMPTS } from '@shared/defaults'
import { redactText } from '@shared/redact'
import type { AiTask, ModelRef, ProviderConfig, Settings, UsageRecord } from '@shared/types'
import { ANTHROPIC_PRICES, isLocalProvider, ProviderError, type ContentPart, type ProviderAdapter } from './providers'

export interface GatewayDeps {
  /** Called once per month when spend crosses the alert threshold. */
  onBudgetAlert?(spent: number, budget: number): void
  settings(): Settings
  adapter(provider: ProviderConfig): ProviderAdapter
  recordUsage(u: UsageRecord): void
  monthCost(): number
  /** Known prices for non-Anthropic models (e.g. from OpenRouter's model list). */
  price?(providerId: string, model: string): [number, number] | undefined
}

export interface RunOptions {
  /** Override the task's system prompt (prompt-library preview). */
  system?: string
  sessionId?: string
  /** Extra literal secrets to scrub (e.g. typed passwords). */
  secrets?: string[]
}

export interface RunResult {
  text: string
  providerId: string
  model: string
  attempts: { providerId: string; model: string; error: string }[]
}

export class NoModelError extends Error {}

export function systemPrompt(settings: Settings, task: AiTask): string {
  return settings.ai.prompts[task]?.system ?? DEFAULT_PROMPTS[task]
}

/** Strip Markdown fences and parse the first JSON object in a model reply. */
export function parseJsonReply<T>(text: string): T {
  const cleaned = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')
  try {
    return JSON.parse(cleaned) as T
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T
    throw new Error('The model did not return valid JSON.')
  }
}

export function createGateway(deps: GatewayDeps) {
  function chain(task: AiTask): { ref: ModelRef; provider: ProviderConfig }[] {
    const s = deps.settings()
    const route = s.ai.routes[task]
    const refs = [route.primary, ...route.fallbacks].filter((r): r is ModelRef => Boolean(r?.model))
    return refs
      .map((ref) => ({ ref, provider: s.ai.providers.find((p) => p.id === ref.providerId && p.enabled)! }))
      .filter((x) => x.provider && (!s.ai.localOnly || isLocalProvider(x.provider)))
  }

  let alertedMonth = ''
  function checkBudget() {
    const s = deps.settings()
    const budget = s.ai.monthlyBudgetUsd
    if (budget === null || !deps.onBudgetAlert) return
    const spent = deps.monthCost()
    const month = new Date().toISOString().slice(0, 7)
    if (spent >= (budget * s.ai.budgetAlertPct) / 100 && alertedMonth !== month) {
      alertedMonth = month
      deps.onBudgetAlert(spent, budget)
    }
  }

  /** Speech-to-text through the "transcribe" route (OpenAI, Azure, Groq or a compatible endpoint). */
  async function transcribe(audio: Buffer, mime: string, opts: RunOptions = {}): Promise<string> {
    const candidates = chain('transcribe')
    if (!candidates.length) throw new NoModelError('Choose a speech-to-text model for "Voice transcription" in Settings → AI models.')
    const route = deps.settings().ai.routes.transcribe
    const errors: string[] = []
    for (const { ref, provider } of candidates) {
      const adapter = deps.adapter(provider)
      if (!adapter.transcribe) {
        errors.push(`${provider.label} has no speech-to-text`)
        continue
      }
      try {
        const text = await adapter.transcribe(audio, mime, ref.model, route.timeoutMs)
        deps.recordUsage({ id: randomUUID(), sessionId: opts.sessionId, task: 'transcribe', providerId: provider.id, model: ref.model, inputTokens: 0, outputTokens: 0, costUsd: null, timestamp: Date.now() })
        return text
      } catch (err) {
        errors.push(`${ref.model}: ${(err as Error).message}`)
      }
    }
    throw new Error(`Transcription failed. ${errors.join(' · ')}`)
  }

  function hasModel(task: AiTask): boolean {
    return chain(task).length > 0
  }

  async function run(task: AiTask, content: ContentPart[], opts: RunOptions = {}): Promise<RunResult> {
    const s = deps.settings()
    const candidates = chain(task)
    if (!candidates.length) {
      throw new NoModelError(
        s.ai.localOnly
          ? 'Local-only mode is on and no local model is set for this task. Pick an Ollama or LM Studio model in Settings → AI.'
          : 'No AI model is set for this task. Choose one in Settings → AI.',
      )
    }
    const route = s.ai.routes[task]
    const safeContent = s.ai.redact
      ? content.map((p) => (p.type === 'text' ? { ...p, text: redactText(p.text, { rules: s.masking, secrets: opts.secrets }) } : p))
      : content
    const attempts: RunResult['attempts'] = []

    for (const { ref, provider } of candidates) {
      const budget = s.ai.monthlyBudgetUsd
      if (budget !== null && !isLocalProvider(provider) && deps.monthCost() >= budget) {
        attempts.push({ providerId: provider.id, model: ref.model, error: `Monthly AI budget of $${budget} reached` })
        continue
      }
      try {
        const res = await deps.adapter(provider).complete({
          model: ref.model,
          system: opts.system ?? systemPrompt(s, task),
          content: safeContent,
          maxTokens: route.maxTokens,
          temperature: route.temperature,
          timeoutMs: route.timeoutMs,
        })
        const price = provider.kind === 'anthropic' ? ANTHROPIC_PRICES[ref.model] : deps.price?.(provider.id, ref.model)
        deps.recordUsage({
          id: randomUUID(),
          sessionId: opts.sessionId,
          task,
          providerId: provider.id,
          model: ref.model,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          costUsd: isLocalProvider(provider) ? 0 : price ? (res.inputTokens * price[0] + res.outputTokens * price[1]) / 1_000_000 : null,
          timestamp: Date.now(),
        })
        checkBudget()
        if (!res.text.trim()) throw new ProviderError('The model returned an empty reply.')
        return { text: res.text, providerId: provider.id, model: ref.model, attempts }
      } catch (err) {
        attempts.push({ providerId: provider.id, model: ref.model, error: (err as Error).message })
        if (err instanceof ProviderError && !err.retryable) break
      }
    }
    const summary = attempts.map((a) => `${a.model}: ${a.error}`).join(' · ')
    throw new Error(`Every model in the chain failed. ${summary}`)
  }

  return { run, hasModel, chain, transcribe }
}

export type Gateway = ReturnType<typeof createGateway>
