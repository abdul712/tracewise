import Anthropic from '@anthropic-ai/sdk'
import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk'
import { PROVIDER_PRESETS } from '@shared/defaults'
import type { ModelInfo, ProviderConfig } from '@shared/types'

export type ContentPart = { type: 'text'; text: string } | { type: 'image'; mime: string; base64: string }

export interface CompletionRequest {
  model: string
  system: string
  content: ContentPart[]
  maxTokens: number
  temperature?: number
  timeoutMs: number
}

export interface CompletionResult {
  text: string
  inputTokens: number
  outputTokens: number
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryable = true,
  ) {
    super(message)
  }
}

/** USD per million tokens for first-party Claude models (Anthropic API list prices). */
export const ANTHROPIC_PRICES: Record<string, [number, number]> = {
  'claude-fable-5-1': [10, 50],
  'claude-fable-5': [10, 50],
  'claude-opus-5-5': [4, 20],
  'claude-opus-5': [5, 25],
  'claude-opus-4-8': [5, 25],
  'claude-opus-4-7': [5, 25],
  'claude-opus-4-6': [5, 25],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-4-5': [1, 5],
}

export interface ProviderAdapter {
  complete(req: CompletionRequest): Promise<CompletionResult>
  listModels(): Promise<ModelInfo[]>
  /** Speech-to-text; only some providers support it. */
  transcribe?(audio: Buffer, mime: string, model: string, timeoutMs: number): Promise<string>
}

export function isLocalProvider(p: ProviderConfig): boolean {
  if (PROVIDER_PRESETS[p.kind].local) return true
  if (p.kind !== 'custom' || !p.baseUrl) return false
  try {
    const host = new URL(p.baseUrl).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '::1'
  } catch {
    return false
  }
}

// ---------- Anthropic (official SDK) ----------

class AnthropicAdapter implements ProviderAdapter {
  constructor(
    private client: Anthropic | AnthropicBedrockMantle,
    private label = 'Anthropic',
    private modelPrefix = '',
  ) {}

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const content: Anthropic.ContentBlockParam[] = req.content.map((part) =>
      part.type === 'text'
        ? { type: 'text', text: part.text }
        : { type: 'image', source: { type: 'base64', media_type: part.mime as 'image/png' | 'image/jpeg', data: part.base64 } },
    )
    try {
      // Sampling parameters are not sent: current Claude models reject temperature.
      const res = await this.client.messages.create(
        { model: req.model, max_tokens: req.maxTokens, system: req.system, messages: [{ role: 'user', content }] },
        { timeout: req.timeoutMs },
      )
      if (res.stop_reason === 'refusal') throw new ProviderError('The model declined this request.', undefined, true)
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      return { text, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new ProviderError(`${this.label} rejected the credentials.`, 401, true)
      if (err instanceof Anthropic.RateLimitError) throw new ProviderError(`${this.label} rate limit reached.`, 429, true)
      if (err instanceof Anthropic.NotFoundError) throw new ProviderError(`Model "${req.model}" was not found.`, 404, true)
      if (err instanceof Anthropic.APIError) throw new ProviderError(`${this.label} error ${err.status ?? ''}: ${err.message}`, err.status, true)
      const e = err as { status?: number; message?: string }
      if (typeof e.status === 'number') throw new ProviderError(`${this.label} error ${e.status}: ${e.message ?? ''}`, e.status, true)
      throw err
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const out: ModelInfo[] = []
    if (this.modelPrefix) {
      // Bedrock: the current Claude models, with Bedrock's "anthropic." prefix.
      for (const id of Object.keys(ANTHROPIC_PRICES)) out.push({ id: `${this.modelPrefix}${id}`, name: id, vision: true })
      return out
    }
    for await (const m of (this.client as Anthropic).models.list({ limit: 100 })) {
      const price = ANTHROPIC_PRICES[m.id]
      const extra = m as unknown as { max_input_tokens?: number }
      out.push({
        id: m.id,
        name: m.display_name,
        contextWindow: extra.max_input_tokens,
        inputPrice: price?.[0],
        outputPrice: price?.[1],
        vision: true,
      })
    }
    return out
  }
}

// ---------- OpenAI-compatible (OpenAI, OpenRouter, Gemini, Groq, Mistral, DeepSeek, Ollama, LM Studio, custom) ----------

class OpenAICompatibleAdapter implements ProviderAdapter {
  constructor(
    private config: ProviderConfig,
    private apiKey: string | null,
  ) {}

  private get baseUrl(): string {
    const url = this.config.baseUrl || PROVIDER_PRESETS[this.config.kind].baseUrl
    if (!url) throw new ProviderError('This provider has no base URL configured.', undefined, false)
    const trimmed = url.replace(/\/+$/, '')
    // Azure OpenAI v1 API: https://<resource>.openai.azure.com/openai/v1
    if (this.config.kind === 'azure' && !/\/openai\/v1$/.test(trimmed)) return `${trimmed.replace(/\/openai$/, '')}/openai/v1`
    return trimmed
  }

  async transcribe(audio: Buffer, mime: string, model: string, timeoutMs: number): Promise<string> {
    const form = new FormData()
    const ext = mime.includes('webm') ? 'webm' : mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'wav'
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), `voice.${ext}`)
    form.append('model', model)
    const res = await fetchWithTimeout(`${this.baseUrl}/audio/transcriptions`, { method: 'POST', headers: this.headers(false), body: form }, timeoutMs)
    if (!res.ok) throw new ProviderError(await describeHttpError(this.config.label, res), res.status, true)
    const json = (await res.json()) as { text?: string }
    return json.text ?? ''
  }

  private headers(json = true): Record<string, string> {
    const h: Record<string, string> = json ? { 'content-type': 'application/json' } : {}
    if (this.apiKey && this.config.kind === 'azure') h['api-key'] = this.apiKey
    else if (this.apiKey) h.authorization = `Bearer ${this.apiKey}`
    if (this.config.kind === 'openrouter') {
      h['HTTP-Referer'] = 'https://github.com/abdul712/tracewise'
      h['X-Title'] = 'Tracewise'
    }
    return h
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const content = req.content.map((part) =>
      part.type === 'text' ? { type: 'text', text: part.text } : { type: 'image_url', image_url: { url: `data:${part.mime};base64,${part.base64}` } },
    )
    const onlyText = req.content.every((p) => p.type === 'text')
    const body: Record<string, unknown> = {
      model: req.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: onlyText ? req.content.map((p) => (p as { text: string }).text).join('\n\n') : content },
      ],
    }
    // OpenAI's newer models only accept max_completion_tokens.
    body[this.config.kind === 'openai' || this.config.kind === 'azure' ? 'max_completion_tokens' : 'max_tokens'] = req.maxTokens
    if (req.temperature !== undefined) body.temperature = req.temperature

    const res = await fetchWithTimeout(`${this.baseUrl}/chat/completions`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) }, req.timeoutMs)
    if (!res.ok) throw new ProviderError(await describeHttpError(this.config.label, res), res.status, true)
    const json = (await res.json()) as {
      choices?: { message?: { content?: string | { text?: string }[] } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
      error?: { message?: string }
    }
    if (json.error) throw new ProviderError(json.error.message ?? 'Provider error')
    const raw = json.choices?.[0]?.message?.content
    const text = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map((p) => p.text ?? '').join('') : ''
    return { text, inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 }
  }

  async listModels(): Promise<ModelInfo[]> {
    const res = await fetchWithTimeout(`${this.baseUrl}/models`, { headers: this.headers() }, 20_000)
    if (!res.ok) throw new ProviderError(await describeHttpError(this.config.label, res), res.status)
    const json = (await res.json()) as {
      data?: {
        id: string
        name?: string
        context_length?: number
        pricing?: { prompt?: string; completion?: string }
        architecture?: { input_modalities?: string[] }
      }[]
      models?: { name: string }[]
    }
    const list = json.data ?? json.models?.map((m) => ({ id: m.name.replace(/^models\//, '') })) ?? []
    return list
      .map((m) => {
        const extra = m as { name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string }; architecture?: { input_modalities?: string[] } }
        const perM = (v?: string) => (v !== undefined && !Number.isNaN(Number(v)) ? Number(v) * 1_000_000 : undefined)
        return {
          id: m.id,
          name: extra.name ?? m.id,
          contextWindow: extra.context_length,
          inputPrice: perM(extra.pricing?.prompt),
          outputPrice: perM(extra.pricing?.completion),
          vision: extra.architecture?.input_modalities?.includes('image'),
        }
      })
      .sort((a, b) => a.id.localeCompare(b.id))
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw new ProviderError(`Timed out after ${Math.round(timeoutMs / 1000)} s`, 408)
    throw new ProviderError(`Could not reach ${new URL(url).host}: ${(err as Error).message}`)
  } finally {
    clearTimeout(timer)
  }
}

async function describeHttpError(label: string, res: Response): Promise<string> {
  let detail = ''
  try {
    const body = (await res.json()) as { error?: { message?: string } | string; message?: string }
    detail = typeof body.error === 'string' ? body.error : (body.error?.message ?? body.message ?? '')
  } catch {
    /* non-JSON error body */
  }
  if (res.status === 401 || res.status === 403) return `${label} rejected the API key.`
  if (res.status === 429) return `${label} rate limit reached.`
  return `${label} returned ${res.status}${detail ? `: ${detail}` : ''}`
}

export function createAdapter(config: ProviderConfig, apiKey: string | null): ProviderAdapter {
  if (config.kind === 'anthropic') {
    if (!apiKey) throw new ProviderError('Add an Anthropic API key in Settings → AI.', undefined, true)
    return new AnthropicAdapter(new Anthropic({ apiKey, baseURL: config.baseUrl || undefined, maxRetries: 1 }))
  }
  if (config.kind === 'bedrock') {
    // Key format "ACCESS_KEY_ID:SECRET_ACCESS_KEY", or empty to use the default AWS credential chain.
    const [accessKey, secretKey] = (apiKey ?? '').split(':')
    const client = new AnthropicBedrockMantle({
      awsRegion: config.extra?.region || 'us-east-1',
      ...(accessKey && secretKey ? { awsAccessKey: accessKey, awsSecretAccessKey: secretKey } : {}),
      maxRetries: 1,
    })
    return new AnthropicAdapter(client as unknown as Anthropic, 'AWS Bedrock', 'anthropic.')
  }
  if (PROVIDER_PRESETS[config.kind].needsKey && !apiKey) throw new ProviderError(`Add an API key for ${config.label} in Settings → AI.`, undefined, true)
  return new OpenAICompatibleAdapter(config, apiKey)
}
