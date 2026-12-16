import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/shared/defaults'
import type { Settings } from '../src/shared/types'
import type { CommandResult, VoiceCommand } from '../src/shared/voice'

// ---------- mocks for the main-process modules (they need Electron) ----------
const settings: Settings = structuredClone(DEFAULT_SETTINGS)
const replies: string[] = []
vi.mock('@main/settings', () => ({ getSettings: () => settings }))
vi.mock('@main/license', () => ({ can: () => true, requireFeature: () => undefined }))
vi.mock('@main/integrations/base', () => ({ connection: () => ({ values: {}, secret: 'test-key' }) }))
vi.mock('@main/ai', () => ({
  gateway: {
    hasModel: () => replies.length > 0,
    run: vi.fn(async () => ({ text: replies.shift() ?? '{"commands":[],"done":true}' })),
  },
}))

/** A WebSocket stand-in: records what the client sends and lets the test answer. */
class FakeSocket {
  static OPEN = 1
  static last: FakeSocket
  readyState = 1
  binaryType = ''
  sent: Record<string, unknown>[] = []
  closed = false
  private listeners: Record<string, ((e: unknown) => void)[]> = {}
  constructor(
    public url: string,
    public init: { headers: Record<string, string> },
  ) {
    FakeSocket.last = this
    queueMicrotask(() => this.fire('open', {}))
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    ;(this.listeners[type] ??= []).push(fn)
  }
  fire(type: string, e: unknown) {
    for (const fn of this.listeners[type] ?? []) fn(e)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>)
  }
  close(code = 1000) {
    this.closed = true
    this.fire('close', { code, reason: '' })
  }
  /** The service sends a JSON message (Gemini sends them as binary frames). */
  serve(msg: unknown, binary = false) {
    const text = JSON.stringify(msg)
    this.fire('message', { data: binary ? new TextEncoder().encode(text).buffer : text })
  }
}
vi.mock('undici', () => ({ WebSocket: FakeSocket }))

const { sanitize, describePage, voiceAgent } = await import('../src/main/extension/voice/agent')
const { resample, startRealtime, stopRealtime, testRealtime } = await import('../src/main/extension/voice/realtime')

function fakeEngine(page = { url: 'https://shop.test/', title: 'Shop', text: 'Username Password Login', elements: [{ role: 'textbox', name: 'Username' }, { role: 'button', name: 'Login' }] }) {
  const ran: VoiceCommand[] = []
  const engine = {
    currentSession: { id: 's1' },
    pageOutline: vi.fn(async () => page),
    executeCommands: vi.fn(async (commands: VoiceCommand[], text: string, via: CommandResult['via'] = 'grammar'): Promise<CommandResult> => {
      ran.push(...commands)
      const bad = commands.findIndex((c) => c.kind === 'click' && c.target.name === 'Missing')
      return bad >= 0 ? { ok: false, text, message: 'Could not find "Missing" on the page.', commands, done: bad, via } : { ok: true, text, message: 'ok', commands, done: commands.length, via }
    }),
    command: vi.fn(async (text: string): Promise<CommandResult> => ({ ok: true, text, message: `grammar: ${text}`, commands: [], done: 1, via: 'grammar' })),
  }
  return { engine, ran }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  replies.length = 0
  Object.assign(settings, structuredClone(DEFAULT_SETTINGS))
})

describe('voice agent', () => {
  it('keeps only well-formed commands', () => {
    const out = sanitize([
      { kind: 'click', target: { name: 'Login' } },
      { kind: 'click', target: {} },
      { kind: 'fill', target: { name: 'Username' } },
      { kind: 'stop' },
      { kind: 'note', text: 'hi', tag: 'weird' },
      { kind: 'wait', ms: 999_999 },
      'nonsense',
    ])
    expect(out).toEqual([
      { kind: 'click', target: { name: 'Login' } },
      { kind: 'note', text: 'hi', tag: 'note' },
      { kind: 'wait', ms: 10_000 },
    ])
  })

  it('describes the page with numbered elements', () => {
    const text = describePage({ url: 'u', title: 't', text: 'body', elements: [{ role: 'checkbox', name: 'Remember me', checked: false }] })
    expect(text).toContain('1. checkbox "Remember me" (not checked)')
    expect(describePage(null)).toMatch(/No page/)
  })

  it('runs grammar commands directly without the model', async () => {
    const { engine } = fakeEngine()
    const r = await voiceAgent('click Login', { engine: engine as never })
    expect(r.ok).toBe(true)
    expect(engine.executeCommands).toHaveBeenCalledWith([{ kind: 'click', target: { name: 'Login' } }], 'click Login')
  })

  it('falls back to the grammar when no model is set', async () => {
    const { engine } = fakeEngine()
    const r = await voiceAgent('log in as the standard user', { engine: engine as never })
    expect(engine.command).toHaveBeenCalled()
    expect(r.message).toMatch(/Voice agent model/)
  })

  it('plans, acts, looks again and stops when done', async () => {
    replies.push(
      JSON.stringify({ commands: [{ kind: 'fill', target: { name: 'Username' }, value: 'standard_user' }, { kind: 'click', target: { name: 'Login' } }], done: false, say: 'Logging in' }),
      JSON.stringify({ commands: [{ kind: 'assertText', text: 'Products' }], done: true, say: 'Logged in' }),
    )
    const { engine, ran } = fakeEngine()
    const r = await voiceAgent('log in as the standard user', { engine: engine as never })
    expect(r).toMatchObject({ ok: true, via: 'agent', done: 3, message: 'Logged in' })
    expect(ran.map((c) => c.kind)).toEqual(['fill', 'click', 'assertText'])
    expect(engine.pageOutline).toHaveBeenCalledTimes(2)
  })

  it('tells the model about a failure and gives up after repeated failures', async () => {
    for (let i = 0; i < 5; i++) replies.push(JSON.stringify({ commands: [{ kind: 'click', target: { name: 'Missing' } }], done: false }))
    const { engine } = fakeEngine()
    const r = await voiceAgent('do the impossible thing', { engine: engine as never })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Missing/)
    expect(engine.executeCommands).toHaveBeenCalledTimes(3)
  })
})

describe('realtime voice', () => {
  it('resamples 16-bit PCM', () => {
    const pcm = Buffer.from(new Int16Array([0, 100, 200, 300]).buffer)
    expect(new Int16Array(resample(pcm, 16_000, 24_000).buffer).length).toBe(6)
    expect(resample(pcm, 16_000, 16_000)).toBe(pcm)
  })

  async function session(provider: Settings['voice']['realtime']['provider'], ready: unknown, binary = false) {
    settings.voice.realtime = { enabled: true, provider, model: '', voiceReplies: true }
    const events: { type: string }[] = []
    const { engine } = fakeEngine()
    const started = startRealtime({ engine: engine as never, broadcast: (_c, e) => events.push(e as { type: string }) })
    await flush()
    const ws = FakeSocket.last
    ws.serve(ready, binary)
    await started
    return { ws, events, engine }
  }

  it('OpenAI: configures the session, runs tool calls and asks for the follow-up reply', async () => {
    const { ws, events, engine } = await session('openai', { type: 'session.updated' })
    expect(ws.url).toBe('wss://api.openai.com/v1/realtime?model=gpt-realtime')
    expect(ws.init.headers.authorization).toBe('Bearer test-key')
    const update = ws.sent[0] as { type: string; session: { type: string; tools: { name: string }[]; audio: { input: { format: { rate: number } } } } }
    expect(update.type).toBe('session.update')
    expect(update.session.type).toBe('realtime')
    expect(update.session.tools.map((t) => t.name)).toEqual(['run_command', 'read_page'])
    expect(update.session.audio.input.format.rate).toBe(24_000)

    const { realtimeAudio } = await import('../src/main/extension/voice/realtime')
    realtimeAudio(new Int16Array(160).buffer)
    expect(ws.sent.at(-1)?.type).toBe('input_audio_buffer.append')

    ws.serve({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'click login' })
    ws.serve({ type: 'response.created' })
    ws.serve({ type: 'response.function_call_arguments.done', call_id: 'c1', name: 'run_command', arguments: '{"instruction":"click Login"}' })
    await flush()
    await flush()
    expect(engine.command).toHaveBeenCalledWith('click Login')
    const out = ws.sent.find((m) => m.type === 'conversation.item.create') as { item: { call_id: string; output: string } }
    expect(out.item.call_id).toBe('c1')
    expect(JSON.parse(out.item.output)).toMatchObject({ ok: true })
    ws.serve({ type: 'response.done', response: { output: [{ type: 'function_call' }] } })
    expect(ws.sent.at(-1)?.type).toBe('response.create')
    ws.serve({ type: 'response.output_audio.delta', delta: Buffer.from([1, 0]).toString('base64') })
    ws.serve({ type: 'response.output_audio_transcript.done', transcript: 'Done' })
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['state', 'heard', 'command', 'audio', 'reply']))
    stopRealtime()
    expect(ws.closed).toBe(true)
  })

  it('Gemini: sends setup, 16 kHz audio and tool responses; reads binary frames', async () => {
    const { ws, engine } = await session('gemini', { setupComplete: {} }, true)
    expect(ws.url).toMatch(/BidiGenerateContent\?key=test-key$/)
    const setup = (ws.sent[0] as { setup: { model: string; tools: { functionDeclarations: { name: string }[] }[] } }).setup
    expect(setup.model).toBe('models/gemini-live-2.5-flash-preview')
    expect(setup.tools[0].functionDeclarations.map((f) => f.name)).toEqual(['run_command', 'read_page'])
    const { realtimeAudio } = await import('../src/main/extension/voice/realtime')
    realtimeAudio(new Int16Array(160).buffer)
    expect((ws.sent.at(-1) as { realtimeInput: { audio: { mimeType: string } } }).realtimeInput.audio.mimeType).toBe('audio/pcm;rate=16000')
    ws.serve({ toolCall: { functionCalls: [{ id: 'f1', name: 'run_command', args: { instruction: 'verify text Products' } }, { id: 'f2', name: 'read_page', args: {} }] } }, true)
    await flush()
    await flush()
    expect(engine.command).toHaveBeenCalledWith('verify text Products')
    const resp = (ws.sent.at(-1) as { toolResponse: { functionResponses: { id: string; response: { result: Record<string, unknown> } }[] } }).toolResponse.functionResponses
    expect(resp.map((r) => r.id)).toEqual(['f1', 'f2'])
    expect(String(resp[1].response.result.page)).toContain('button "Login"')
    stopRealtime()
  })

  it('Phonic: sends config with inline tools and 40 ms audio chunks; answers tool calls', async () => {
    const { ws, engine } = await session('phonic', { type: 'ready_to_start_conversation' })
    expect(ws.url).toBe('wss://api.phonic.ai/v1/sts/ws')
    const config = ws.sent[0] as { type: string; input_format: string; tools: { type: string; tool_schema: { function: { name: string; strict: boolean } } }[] }
    expect(config.type).toBe('config')
    expect(config.input_format).toBe('pcm_16000')
    expect(config.tools[0]).toMatchObject({ type: 'custom_websocket', tool_schema: { function: { name: 'run_command', strict: true } } })
    const { realtimeAudio } = await import('../src/main/extension/voice/realtime')
    const before = ws.sent.length
    realtimeAudio(new Int16Array(1600).buffer) // 100 ms
    expect(ws.sent.length - before).toBe(3)
    ws.serve({ type: 'tool_call', tool_call_id: 't1', tool_name: 'run_command', parameters: { instruction: 'click Login' } })
    await flush()
    await flush()
    expect(engine.command).toHaveBeenCalledWith('click Login')
    expect(ws.sent.at(-1)).toMatchObject({ type: 'tool_call_output', tool_call_id: 't1', output: { ok: true } })
    stopRealtime()
  })

  it('tests a connection by waiting for the service to accept the session', async () => {
    const r = testRealtime('openai')
    await flush()
    FakeSocket.last.serve({ type: 'session.updated' })
    expect(await r).toMatchObject({ ok: true })
    const bad = testRealtime('phonic')
    await flush()
    FakeSocket.last.serve({ type: 'error', error: { message: 'Invalid API key' } })
    expect(await bad).toEqual({ ok: false, message: 'Invalid API key' })
  })
})
