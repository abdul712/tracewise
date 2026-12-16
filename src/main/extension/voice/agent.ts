import { gateway } from '@main/ai'
import { parseJsonReply } from '@main/ai/gateway'
import type { ExtensionContext } from '@main/features'
import type { PageOutline } from '@main/recorder/commands'
import { parseCommands, type CommandResult, type VoiceCommand, type VoiceCommandKind } from '@shared/voice'

/**
 * Voice agent: turns a free-form request ("log in as the standard user and add two
 * items to the cart") into recorder commands. It looks at the page, asks the "Voice agent"
 * model for the next commands, runs them, looks again, and repeats until the model says
 * it is done. Every command runs through the recorder, so each action is a normal step.
 * Without a model, it falls back to the built-in grammar.
 */

const MAX_ROUNDS = 8
const MAX_FAILURES = 2

const KINDS = new Set<VoiceCommandKind>(['navigate', 'back', 'forward', 'reload', 'click', 'fill', 'type', 'select', 'check', 'press', 'scroll', 'scrollTo', 'wait', 'assertText', 'assertVisible', 'assertValue', 'assertUrl', 'note', 'fail', 'screenshot'])

interface AgentReply {
  commands?: unknown[]
  done?: boolean
  say?: string
}

/** Keep only well-formed commands the agent may run (no pause, resume or stop). */
export function sanitize(raw: unknown[] | undefined): VoiceCommand[] {
  const out: VoiceCommand[] = []
  for (const c of raw ?? []) {
    if (!c || typeof c !== 'object') continue
    const cmd = c as Record<string, unknown>
    if (!KINDS.has(cmd.kind as VoiceCommandKind)) continue
    const target = cmd.target as { name?: unknown } | undefined
    if (['click', 'fill', 'select', 'check', 'scrollTo', 'assertVisible', 'assertValue'].includes(cmd.kind as string) && (typeof target?.name !== 'string' || !target.name.trim())) continue
    if (['fill', 'select', 'assertValue', 'type'].includes(cmd.kind as string) && typeof cmd.value !== 'string') continue
    if (cmd.kind === 'navigate' && typeof cmd.url !== 'string') continue
    if (cmd.kind === 'assertText' && typeof cmd.text !== 'string') continue
    if (cmd.kind === 'check' && typeof cmd.on !== 'boolean') cmd.on = true
    if (cmd.kind === 'note' && typeof cmd.text !== 'string') continue
    if (cmd.kind === 'note' && !['note', 'problem', 'question', 'idea', 'praise'].includes(cmd.tag as string)) cmd.tag = 'note'
    if (cmd.kind === 'fail' && typeof cmd.text !== 'string') cmd.text = ''
    if (cmd.kind === 'wait') cmd.ms = Math.min(10_000, Math.max(200, Number(cmd.ms) || 1000))
    out.push(cmd as unknown as VoiceCommand)
  }
  return out.slice(0, 10)
}

/** The page as the model sees it: URL, title, visible text and numbered elements. */
export function describePage(page: PageOutline | null): string {
  if (!page) return 'No page is open (screen recording). Only notes, screenshots and "fail" are possible.'
  const els = page.elements
    .map((e, i) => `${i + 1}. ${e.role} "${e.name}"${e.value ? ` value="${e.value}"` : ''}${e.checked !== undefined ? (e.checked ? ' (checked)' : ' (not checked)') : ''}`)
    .join('\n')
  return `URL: ${page.url}\nTitle: ${page.title}\nVisible text (start): ${page.text.slice(0, 1500)}\nElements:\n${els}`
}

export async function voiceAgent(text: string, { engine }: Pick<ExtensionContext, 'engine'>): Promise<CommandResult> {
  const session = engine.currentSession
  if (!session) throw new Error('Start a recording session to use voice commands.')

  // What the grammar reads fully runs directly: quicker, free and predictable.
  const parsed = parseCommands(text)
  if (parsed.commands.length && !parsed.unknown.length) return engine.executeCommands(parsed.commands, text)
  if (!gateway.hasModel('voice')) {
    const r = await engine.command(text)
    return { ...r, message: `${r.message} For free-form requests, choose a Voice agent model in Settings → AI models.` }
  }

  const history: string[] = []
  const all: VoiceCommand[] = []
  let failures = 0
  let done = 0
  let say = ''
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const page = await engine.pageOutline()
    const prompt = [`Tester's request: ${text}`, history.length ? `Done so far:\n${history.join('\n')}` : 'Nothing done yet.', `Current page:\n${describePage(page)}`].join('\n\n')
    let reply: AgentReply
    try {
      const res = await gateway.run('voice', [{ type: 'text', text: prompt }], { sessionId: session.id })
      reply = parseJsonReply<AgentReply>(res.text)
    } catch (err) {
      return { ok: false, text, message: `Voice agent: ${(err as Error).message}`, commands: all, done, via: 'agent' }
    }
    say = reply.say?.trim() || say
    const commands = sanitize(reply.commands)
    if (!commands.length) break
    const r = await engine.executeCommands(commands, text, 'agent')
    all.push(...commands)
    done += r.done
    history.push(...commands.slice(0, r.done).map((c) => `✓ ${JSON.stringify(c)}`))
    if (!r.ok) {
      history.push(`✗ ${JSON.stringify(commands[r.done])} failed: ${r.message}`)
      if (++failures > MAX_FAILURES) return { ok: false, text, message: r.message, commands: all, done, via: 'agent' }
      continue
    }
    if (reply.done || !engine.currentSession) break
  }
  if (!done) return { ok: false, text, message: say || `The voice agent could not do "${text}" on this page.`, commands: all, done, via: 'agent' }
  return { ok: true, text, message: say || `Done: ${done} step${done === 1 ? '' : 's'}`, commands: all, done, via: 'agent' }
}
