import { describeCommand, PAGE_COMMANDS, type CommandTarget, type VoiceCommand } from '@shared/voice'
import type { PageInput } from './drivers/types'

/** What the in-page helper `__twFind` returns. */
interface Found {
  found: boolean
  count: number
  x: number
  y: number
  tag: string
  role?: string
  name: string
  text: boolean
  select: boolean
  checkbox: boolean
  checked: boolean
  value?: string
}

/** Page outline for suggestions and the voice agent. */
export interface PageOutline {
  url: string
  title: string
  elements: { role: string; name: string; value?: string; checked?: boolean }[]
  text: string
}

/** Recorder operations a command can use besides the page itself. */
export interface CommandHost {
  input?: PageInput
  paused: boolean
  currentUrl(): string
  note(text: string, tag: Extract<VoiceCommand, { kind: 'note' }>['tag']): Promise<void>
  markFail(text: string): Promise<void>
  screenshot(): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  stop(): Promise<void>
  assertUrl(): Promise<void>
  /** Record an assertion that did not hold, as a failed step. */
  failedAssert(description: string, kind: 'text' | 'visible' | 'value' | 'url', expected: string | undefined, reason: string): Promise<void>
}

export class CommandError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const js = (v: unknown) => JSON.stringify(v)

/** Turn a relative address ("/cart") into one on the current site. */
export function resolveUrl(url: string, current: string): string {
  if (/^[a-z]+:\/\//i.test(url)) return url
  try {
    return new URL(url, current).toString()
  } catch {
    return url
  }
}

async function find(input: PageInput, target: CommandTarget): Promise<Found> {
  const f = await input.evaluate<Found | undefined>(`window.__twFind ? window.__twFind(${js(target)}) : undefined`)
  if (!f) throw new CommandError('This page is not ready for commands yet. Wait for it to load, then try again.')
  if (!f.found) throw new CommandError(`Could not find "${target.name}"${target.role ? ` (${target.role})` : ''} on the page.`)
  return f
}

/** Run one command. Throws CommandError with a message for the tester when it cannot. */
export async function runCommand(cmd: VoiceCommand, host: CommandHost): Promise<string> {
  if (PAGE_COMMANDS.has(cmd.kind)) {
    if (!host.input) throw new CommandError('Commands that use the page need a browser or embedded session. In screen mode, use notes, screenshots and Mark fail.')
    if (host.paused) throw new CommandError('Recording is paused. Say "resume" first.')
  }
  const input = host.input!
  switch (cmd.kind) {
    case 'navigate':
      await input.goto(resolveUrl(cmd.url, host.currentUrl()))
      break
    case 'back':
    case 'forward':
    case 'reload':
      await input.history(cmd.kind)
      break
    case 'click': {
      const f = await find(input, cmd.target)
      await input.click(f.x, f.y, { double: cmd.double })
      await input.settle()
      break
    }
    case 'check': {
      const f = await find(input, cmd.target)
      if (!f.checkbox) throw new CommandError(`"${f.name || cmd.target.name}" is not a checkbox.`)
      if (f.checked !== cmd.on) {
        await input.click(f.x, f.y)
        await input.settle()
      }
      break
    }
    case 'fill': {
      const f = await find(input, { ...cmd.target, role: cmd.target.role ?? 'textbox' })
      if (!f.text) throw new CommandError(`"${f.name || cmd.target.name}" is not a text field.`)
      await input.click(f.x, f.y)
      await input.evaluate('window.__twSelectAll && window.__twSelectAll()')
      if (cmd.value) await input.insertText(cmd.value)
      else await input.press('Delete')
      await input.evaluate('window.__twFlush && window.__twFlush()')
      break
    }
    case 'type':
      await input.insertText(cmd.value)
      await input.evaluate('window.__twFlush && window.__twFlush()')
      break
    case 'select': {
      const f = await find(input, { ...cmd.target, role: cmd.target.role ?? 'combobox' })
      if (f.select) {
        const r = await input.evaluate<{ ok: boolean; message?: string }>(`window.__twChoose(${js(cmd.value)})`)
        if (!r.ok) throw new CommandError(r.message ?? `Could not choose "${cmd.value}".`)
      } else {
        // A custom dropdown: open it, then click the option.
        await input.click(f.x, f.y)
        await sleep(300)
        const o = await find(input, { name: cmd.value })
        await input.click(o.x, o.y)
        await input.settle()
      }
      break
    }
    case 'press':
      await input.press(cmd.key)
      await input.settle()
      break
    case 'scroll': {
      if (cmd.direction === 'top' || cmd.direction === 'bottom') await input.evaluate(`window.scrollTo({ top: ${cmd.direction === 'top' ? 0 : 'document.body.scrollHeight'}, behavior: 'instant' })`)
      else await input.wheel(cmd.direction === 'down' ? 600 : -600)
      break
    }
    case 'scrollTo':
      await find(input, cmd.target)
      break
    case 'wait':
      await sleep(cmd.ms)
      break
    case 'assertText': {
      const r = await input.evaluate<{ ok: boolean; message?: string }>(`window.__twAssert(${js({ kind: 'text', text: cmd.text })})`)
      if (!r.ok) {
        await host.failedAssert(`Verify text "${cmd.text}"`, 'text', cmd.text, r.message ?? 'Not found')
        throw new CommandError(r.message ?? `"${cmd.text}" is not on the page.`)
      }
      break
    }
    case 'assertVisible':
    case 'assertValue': {
      const a = cmd.kind === 'assertVisible' ? { kind: 'visible', target: cmd.target } : { kind: 'value', target: { ...cmd.target, role: cmd.target.role ?? 'textbox' }, value: cmd.value }
      const r = await input.evaluate<{ ok: boolean; message?: string }>(`window.__twAssert(${js(a)})`)
      if (!r.ok) {
        await host.failedAssert(describeCommand(cmd), cmd.kind === 'assertVisible' ? 'visible' : 'value', cmd.kind === 'assertValue' ? cmd.value : undefined, r.message ?? 'Not found')
        throw new CommandError(r.message ?? 'The check did not pass.')
      }
      break
    }
    case 'assertUrl': {
      const url = host.currentUrl()
      if (cmd.expected && !url.toLowerCase().includes(cmd.expected.toLowerCase().replace(/\s+/g, ''))) {
        await host.failedAssert(`Verify the URL contains "${cmd.expected}"`, 'url', cmd.expected, `The URL is ${url}`)
        throw new CommandError(`The URL is ${url}, which does not contain "${cmd.expected}".`)
      }
      await host.assertUrl()
      break
    }
    case 'note':
      await host.note(cmd.text, cmd.tag)
      break
    case 'fail':
      await host.markFail(cmd.text)
      break
    case 'screenshot':
      await host.screenshot()
      break
    case 'pause':
      await host.pause()
      break
    case 'resume':
      await host.resume()
      break
    case 'stop':
      await host.stop()
      break
  }
  return describeCommand(cmd)
}

/** Read the page for the voice agent. */
export async function outline(input: PageInput | undefined): Promise<PageOutline | null> {
  if (!input) return null
  return (await input.evaluate<PageOutline | undefined>('window.__twOutline ? window.__twOutline() : undefined').catch(() => undefined)) ?? null
}
