import { WebSocket } from 'undici'
import type { ConnectionTestResult, RealtimeEvent } from '@shared/api'
import { REALTIME_INTEGRATION } from '@shared/integrations'
import { redactText } from '@shared/redact'
import type { RealtimeVoiceProvider, Settings } from '@shared/types'
import { parseCommands, type CommandResult } from '@shared/voice'
import { gateway } from '@main/ai'
import { connection } from '@main/integrations/base'
import { can, requireFeature } from '@main/license'
import type { ProContext } from '@main/pro'
import { getSettings } from '@main/settings'
import { describePage, voiceAgent } from './agent'

/**
 * Realtime voice (Pro): a speech-to-speech conversation with OpenAI Realtime, Gemini Live
 * or Phonic, using the tester's own API key. The service hears the tester and calls two
 * tools: run_command (a Tracewise command, run and recorded like any other) and read_page.
 * Microphone audio arrives from the recorder bar as 16-bit mono PCM at 16 kHz.
 */

export const INSTRUCTIONS = `You are the voice assistant inside Tracewise, a tool that records manual software tests. A tester is testing a web page and talks to you.
When the tester asks you to do something in the page or to record something, call run_command once per action with a short instruction, for example:
"click Login", "type standard_user into Username", "select Price (low to high) from Sort", "check Remember me", "press Enter", "go to example.com",
"verify text Products", "verify the URL contains inventory", "problem: the total is wrong", "mark failed because the cart is empty", "take a screenshot".
Use the names the tester says, or names from read_page. Call read_page when you need to know what is on the page.
Never say you did something without calling run_command, and report failures honestly. Keep replies to a few words.`

const TOOLS = [
  {
    name: 'run_command',
    description: 'Do one action in the page under test, or record a note, check or failure. The action is recorded as a test step.',
    parameters: { type: 'object', properties: { instruction: { type: 'string', description: 'One short instruction, e.g. "click Login" or "verify text Products".' } }, required: ['instruction'], additionalProperties: false },
  },
  {
    name: 'read_page',
    description: 'Read the current page: URL, title, visible text and the interactive elements with their names.',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
]

type ToolHandler = (name: string, args: Record<string, unknown>) => Promise<unknown>

interface Callbacks {
  ready(): void
  heard(text: string): void
  reply(text: string): void
  /** 16-bit mono PCM at 24 kHz. */
  audio(pcm: Buffer): void
  tool: ToolHandler
  error(message: string): void
  closed(): void
}

interface Adapter {
  /** 16-bit mono PCM at 16 kHz. */
  audio(pcm: Buffer): void
  close(): void
}

/** Linear resampling of 16-bit mono PCM. */
export function resample(pcm: Buffer, from: number, to: number): Buffer {
  if (from === to) return pcm
  const input = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2))
  const n = Math.floor((input.length * to) / from)
  const out = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i * from) / to
    const a = Math.floor(x)
    const b = Math.min(input.length - 1, a + 1)
    out[i] = Math.round(input[a] + (input[b] - input[a]) * (x - a))
  }
  return Buffer.from(out.buffer)
}

function textOf(data: unknown): string {
  if (typeof data === 'string') return data
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8')
  return String(data)
}

function socket(url: string, headers: Record<string, string>, cb: Callbacks, onMessage: (msg: Record<string, unknown>) => void, onOpen: (ws: WebSocket) => void): WebSocket {
  const ws = new WebSocket(url, { headers })
  ws.binaryType = 'arraybuffer'
  ws.addEventListener('open', () => onOpen(ws))
  ws.addEventListener('message', (e) => {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(textOf(e.data)) as Record<string, unknown>
    } catch {
      return
    }
    onMessage(msg)
  })
  ws.addEventListener('error', (e) => cb.error((e as unknown as { message?: string }).message || 'Connection failed.'))
  ws.addEventListener('close', (e) => {
    if (e.code !== 1000 && e.code !== 1005 && e.reason) cb.error(`Closed by the service: ${e.reason} (${e.code})`)
    cb.closed()
  })
  return ws
}

const send = (ws: WebSocket, msg: unknown) => {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}

// ---------- OpenAI Realtime ----------

function openai(key: string, model: string, voiceReplies: boolean, cb: Callbacks): Adapter {
  let pendingOutputs = 0
  let responding = false
  const ws = socket(
    `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
    { authorization: `Bearer ${key}` },
    cb,
    (m) => {
      switch (m.type) {
        case 'session.updated':
          cb.ready()
          break
        case 'conversation.item.input_audio_transcription.completed':
          if (String(m.transcript ?? '').trim()) cb.heard(String(m.transcript).trim())
          break
        case 'response.created':
          responding = true
          break
        case 'response.output_audio.delta':
          if (voiceReplies) cb.audio(Buffer.from(String(m.delta), 'base64'))
          break
        case 'response.output_audio_transcript.done':
        case 'response.output_text.done': {
          const t = String(m.transcript ?? m.text ?? '').trim()
          if (t) cb.reply(t)
          break
        }
        case 'response.function_call_arguments.done': {
          let args: Record<string, unknown> = {}
          try {
            args = JSON.parse(String(m.arguments || '{}')) as Record<string, unknown>
          } catch {
            /* empty arguments */
          }
          pendingOutputs++
          void cb.tool(String(m.name), args).then((output) => {
            send(ws, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: m.call_id, output: JSON.stringify(output) } })
            pendingOutputs--
            // Ask for the follow-up reply once the current response is over.
            if (!responding && pendingOutputs === 0) send(ws, { type: 'response.create' })
          })
          break
        }
        case 'response.done':
          responding = false
          if (pendingOutputs === 0 && (m.response as { output?: { type: string }[] } | undefined)?.output?.some((o) => o.type === 'function_call')) send(ws, { type: 'response.create' })
          break
        case 'error':
          cb.error(String((m.error as { message?: string } | undefined)?.message ?? 'OpenAI Realtime error'))
          break
      }
    },
    (w) =>
      send(w, {
        type: 'session.update',
        session: {
          type: 'realtime',
          instructions: INSTRUCTIONS,
          output_modalities: voiceReplies ? ['audio'] : ['text'],
          audio: {
            input: { format: { type: 'audio/pcm', rate: 24_000 }, transcription: { model: 'gpt-4o-mini-transcribe' }, turn_detection: { type: 'server_vad', silence_duration_ms: 600 } },
            output: { format: { type: 'audio/pcm', rate: 24_000 } },
          },
          tools: TOOLS.map((t) => ({ type: 'function', ...t })),
          tool_choice: 'auto',
        },
      }),
  )
  return {
    audio: (pcm) => send(ws, { type: 'input_audio_buffer.append', audio: resample(pcm, 16_000, 24_000).toString('base64') }),
    close: () => ws.close(1000),
  }
}

// ---------- Gemini Live ----------

function gemini(key: string, model: string, voiceReplies: boolean, cb: Callbacks): Adapter {
  let heard = ''
  let said = ''
  const flushHeard = () => {
    if (heard.trim()) cb.heard(heard.trim())
    heard = ''
  }
  const ws = socket(
    `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`,
    {},
    cb,
    (m) => {
      if (m.setupComplete) cb.ready()
      const sc = m.serverContent as
        | { inputTranscription?: { text?: string }; outputTranscription?: { text?: string }; modelTurn?: { parts?: { inlineData?: { data: string }; text?: string }[] }; turnComplete?: boolean }
        | undefined
      if (sc) {
        if (sc.inputTranscription?.text) heard += sc.inputTranscription.text
        if (sc.outputTranscription?.text) {
          flushHeard()
          said += sc.outputTranscription.text
        }
        for (const p of sc.modelTurn?.parts ?? []) {
          if (p.inlineData?.data && voiceReplies) cb.audio(Buffer.from(p.inlineData.data, 'base64'))
          if (p.text) said += p.text
        }
        if (sc.turnComplete) {
          flushHeard()
          if (said.trim()) cb.reply(said.trim())
          said = ''
        }
      }
      const call = m.toolCall as { functionCalls?: { id: string; name: string; args?: Record<string, unknown> }[] } | undefined
      if (call?.functionCalls?.length) {
        flushHeard()
        void Promise.all(call.functionCalls.map(async (f) => ({ id: f.id, name: f.name, response: { result: await cb.tool(f.name, f.args ?? {}) } }))).then((functionResponses) => send(ws, { toolResponse: { functionResponses } }))
      }
      const err = m.error as { message?: string } | undefined
      if (err?.message) cb.error(err.message)
    },
    (w) =>
      send(w, {
        setup: {
          model: model.startsWith('models/') ? model : `models/${model}`,
          // Native-audio models answer in audio only; replies are muted here when not wanted.
          generationConfig: { responseModalities: ['AUDIO'] },
          systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
          tools: [{ functionDeclarations: TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters: { type: 'object', properties: parameters.properties, required: parameters.required } })) }],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
      }),
  )
  return {
    audio: (pcm) => send(ws, { realtimeInput: { audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' } } }),
    close: () => ws.close(1000),
  }
}

// ---------- Phonic ----------

function phonic(key: string, model: string, voiceReplies: boolean, cb: Callbacks): Adapter {
  let said = ''
  const ws = socket(
    'wss://api.phonic.ai/v1/sts/ws',
    { authorization: `Bearer ${key}` },
    cb,
    (m) => {
      switch (m.type) {
        case 'ready_to_start_conversation':
          cb.ready()
          break
        case 'input_text':
          if (String(m.text ?? '').trim()) cb.heard(String(m.text).trim())
          break
        case 'audio_chunk':
        case 'audio_chunk_response':
          if (voiceReplies && m.audio) cb.audio(Buffer.from(String(m.audio), 'base64'))
          if (m.text) said += String(m.text)
          break
        case 'assistant_finished_speaking':
        case 'interrupted_response':
          if (said.trim()) cb.reply(said.trim())
          said = ''
          break
        case 'tool_call':
          void cb.tool(String(m.tool_name), (m.parameters as Record<string, unknown>) ?? {}).then((output) => send(ws, { type: 'tool_call_output', tool_call_id: m.tool_call_id, output }))
          break
        case 'assistant_ended_conversation':
          ws.close(1000)
          break
        case 'error':
          cb.error(String((m.error as { message?: string } | undefined)?.message ?? 'Phonic error'))
          break
      }
    },
    (w) =>
      send(w, {
        type: 'config',
        ...(model ? { model } : {}),
        system_prompt: INSTRUCTIONS,
        input_format: 'pcm_16000',
        output_format: 'pcm_24000',
        tools: TOOLS.map(({ name, description, parameters }) => ({
          type: 'custom_websocket',
          tool_schema: { type: 'function', function: { name, description, parameters, strict: true } },
          execution_mode: 'sync',
          tool_call_output_timeout_ms: 60_000,
        })),
      }),
  )
  return {
    // Phonic takes chunks of at most 40 ms (640 samples at 16 kHz).
    audio: (pcm) => {
      for (let o = 0; o < pcm.length; o += 1280) send(ws, { type: 'audio_chunk', audio: pcm.subarray(o, o + 1280).toString('base64') })
    },
    close: () => ws.close(1000),
  }
}

/** Model used when testing a service that is not the selected one. */
export const DEFAULT_REALTIME_MODEL: Record<RealtimeVoiceProvider, string> = { openai: 'gpt-realtime', gemini: 'gemini-live-2.5-flash-preview', phonic: 'phonic-1.1' }

const ADAPTERS: Record<RealtimeVoiceProvider, (key: string, model: string, voiceReplies: boolean, cb: Callbacks) => Adapter> = { openai, gemini, phonic }

function keyFor(s: Settings): string {
  return connection(REALTIME_INTEGRATION[s.voice.realtime.provider]).secret
}

// ---------- session manager ----------

let active: Adapter | null = null

/** Run what the service asked for. Grammar first, then the voice agent for free-form text. */
async function runInstruction(text: string, ctx: ProContext): Promise<CommandResult> {
  const { commands, unknown } = parseCommands(text)
  const agent = getSettings().voice.agent && can('voiceAgent') && gateway.hasModel('voice')
  return commands.length && !unknown.length ? ctx.engine.command(text) : agent ? voiceAgent(text, ctx) : ctx.engine.command(text)
}

export async function startRealtime(ctx: ProContext): Promise<void> {
  requireFeature('realtimeVoice')
  if (!ctx.engine.currentSession) throw new Error('Start a recording session first.')
  stopRealtime()
  const s = getSettings()
  const key = keyFor(s)
  const emit = (e: RealtimeEvent) => ctx.broadcast('voice:realtime', e)
  emit({ type: 'state', state: 'connecting' })
  const masking = s.masking
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => fail('The realtime service did not answer in 15 seconds.'), 15_000)
    function fail(message: string) {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        active?.close()
        active = null
        reject(new Error(message))
      } else emit({ type: 'state', state: 'error', message })
    }
    const adapter = ADAPTERS[s.voice.realtime.provider](key, s.voice.realtime.model || DEFAULT_REALTIME_MODEL[s.voice.realtime.provider], s.voice.realtime.voiceReplies, {
      ready: () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        emit({ type: 'state', state: 'listening' })
        resolve()
      },
      heard: (text) => emit({ type: 'heard', text }),
      reply: (text) => emit({ type: 'reply', text }),
      audio: (pcm) => emit({ type: 'audio', pcm: pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer }),
      tool: async (name, args) => {
        try {
          if (name === 'read_page') return { page: redactText(describePage(await ctx.engine.pageOutline()), { rules: masking }) }
          if (name !== 'run_command') return { ok: false, error: `Unknown tool ${name}` }
          const result = await runInstruction(String(args.instruction ?? ''), ctx)
          emit({ type: 'command', result })
          return { ok: result.ok, result: result.message }
        } catch (err) {
          return { ok: false, error: (err as Error).message }
        }
      },
      error: (message) => fail(message),
      closed: () => {
        if (active === adapter) active = null
        if (settled) emit({ type: 'state', state: 'stopped' })
        else fail('The realtime service closed the connection.')
      },
    })
    active = adapter
  })
}

export function realtimeAudio(pcm: ArrayBuffer) {
  active?.audio(Buffer.from(pcm))
}

export function stopRealtime() {
  active?.close()
  active = null
}

/** Connect, wait for the service to accept the configuration, then hang up. */
export async function testRealtime(provider?: RealtimeVoiceProvider): Promise<ConnectionTestResult> {
  const s = getSettings()
  const p = provider ?? s.voice.realtime.provider
  let key: string
  try {
    key = connection(REALTIME_INTEGRATION[p]).secret
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
  return new Promise((resolve) => {
    let adapter: Adapter | null = null
    let finished = false
    const done = (r: ConnectionTestResult) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      adapter?.close()
      adapter = null
      resolve(r)
    }
    const timer = setTimeout(() => done({ ok: false, message: 'No answer in 15 seconds.' }), 15_000)
    adapter = ADAPTERS[p](key, p === s.voice.realtime.provider && s.voice.realtime.model ? s.voice.realtime.model : DEFAULT_REALTIME_MODEL[p], false, {
      ready: () => done({ ok: true, message: 'Connected. The service accepted the voice session.' }),
      heard: () => undefined,
      reply: () => undefined,
      audio: () => undefined,
      tool: async () => ({}),
      error: (message) => done({ ok: false, message }),
      closed: () => done({ ok: false, message: 'The service closed the connection.' }),
    })
  })
}
