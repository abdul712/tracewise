import type { NoteTag } from './types'

/**
 * Voice and typed commands for the recorder.
 *
 * A small, deterministic grammar ("click Sign in", "type standard user into Username",
 * "verify text Products"). It needs no AI and works offline; the Pro voice agent builds
 * on the same commands for free-form requests.
 */

/** What a command acts on: an element's visible name, with an optional role hint. */
export interface CommandTarget {
  name: string
  role?: TargetRole
  /** 0-based position among matches; -1 is the last one. */
  nth?: number
}

export type TargetRole = 'button' | 'link' | 'textbox' | 'checkbox' | 'radio' | 'combobox' | 'tab' | 'menuitem' | 'heading' | 'img' | 'option'

export type VoiceCommand =
  | { kind: 'navigate'; url: string }
  | { kind: 'back' }
  | { kind: 'forward' }
  | { kind: 'reload' }
  | { kind: 'click'; target: CommandTarget; double?: boolean }
  | { kind: 'fill'; target: CommandTarget; value: string }
  | { kind: 'type'; value: string }
  | { kind: 'select'; target: CommandTarget; value: string }
  | { kind: 'check'; target: CommandTarget; on: boolean }
  | { kind: 'press'; key: string }
  | { kind: 'scroll'; direction: 'up' | 'down' | 'top' | 'bottom' }
  | { kind: 'scrollTo'; target: CommandTarget }
  | { kind: 'wait'; ms: number }
  | { kind: 'assertText'; text: string }
  | { kind: 'assertVisible'; target: CommandTarget }
  | { kind: 'assertValue'; target: CommandTarget; value: string }
  | { kind: 'assertUrl'; expected?: string }
  | { kind: 'note'; text: string; tag: NoteTag }
  | { kind: 'fail'; text: string }
  | { kind: 'screenshot' }
  | { kind: 'pause' }
  | { kind: 'resume' }
  | { kind: 'stop' }

export type VoiceCommandKind = VoiceCommand['kind']

/** Outcome of running what the tester said. */
export interface CommandResult {
  ok: boolean
  /** What was heard or typed. */
  text: string
  /** Short summary for the recorder bar. */
  message: string
  commands: VoiceCommand[]
  /** How many commands ran before one failed (all of them when ok). */
  done: number
  /** Which engine understood the request. */
  via: 'grammar' | 'agent'
}

/** Commands that act on the page (and so need a browser or embedded session). */
export const PAGE_COMMANDS = new Set<VoiceCommandKind>(['navigate', 'back', 'forward', 'reload', 'click', 'fill', 'type', 'select', 'check', 'press', 'scroll', 'scrollTo', 'assertText', 'assertVisible', 'assertValue', 'assertUrl'])

const ROLE_WORDS: [RegExp, TargetRole][] = [
  [/\s+(?:menu item|menuitem)$/, 'menuitem'],
  [/\s+(?:check ?box|tick ?box)$/, 'checkbox'],
  [/\s+radio(?: button)?$/, 'radio'],
  [/\s+(?:button|btn)$/, 'button'],
  [/\s+link$/, 'link'],
  [/\s+tab$/, 'tab'],
  [/\s+(?:drop ?down|select|select box|combo ?box|picker|list)$/, 'combobox'],
  [/\s+(?:text ?box|text field|field|input|input box|box|area|text area)$/, 'textbox'],
  [/\s+(?:heading|header|title)$/, 'heading'],
  [/\s+(?:icon|image|logo|picture)$/, 'img'],
  [/\s+option$/, 'option'],
]

const ORDINALS: Record<string, number> = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4, sixth: 5, seventh: 6, eighth: 7, ninth: 8, tenth: 9, last: -1 }

const KEYS: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  space: 'Space',
  spacebar: 'Space',
  backspace: 'Backspace',
  delete: 'Delete',
  'arrow up': 'ArrowUp',
  'up arrow': 'ArrowUp',
  'arrow down': 'ArrowDown',
  'down arrow': 'ArrowDown',
  'arrow left': 'ArrowLeft',
  'left arrow': 'ArrowLeft',
  'arrow right': 'ArrowRight',
  'right arrow': 'ArrowRight',
  'page down': 'PageDown',
  'page up': 'PageUp',
  home: 'Home',
  end: 'End',
}

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30 }

const TAGS: Record<string, NoteTag> = { problem: 'problem', bug: 'problem', issue: 'problem', question: 'question', idea: 'idea', suggestion: 'idea', praise: 'praise', nice: 'praise', note: 'note', comment: 'note' }

/** Remove quotes and trailing punctuation that speech-to-text adds. */
function clean(s: string): string {
  return s
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/[.!?,;:]+$/, '')
    .trim()
}

/** Spoken symbols in typed values ("standard underscore user" → "standard_user"). */
export function spokenValue(s: string): string {
  return clean(s)
    .replace(/\s*\b(?:underscore)\b\s*/gi, '_')
    .replace(/\s*\bat sign\b\s*/gi, '@')
    .replace(/\s+dot\s+(com|org|net|io|dev|app|co)\b/gi, '.$1')
}

/** "example dot com slash login" → "https://example.com/login"; null when it does not look like an address. */
export function spokenUrl(s: string): string | null {
  let u = clean(s)
    .replace(/\s+dot\s+/gi, '.')
    .replace(/\s*\bslash\b\s*/gi, '/')
    .replace(/\s*\bcolon\b\s*/gi, ':')
    .replace(/^(?:the\s+)?(?:url|address|page|site|website)\s+/i, '')
  if (/\s/.test(u.trim())) return null
  u = u.trim()
  if (/^https?:\/\//i.test(u)) return u
  if (/^localhost(?::\d+)?(\/|$)/i.test(u) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(u)) return `http://${u}`
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i.test(u)) return `https://${u.toLowerCase().replace(/\/$/, '') + (u.endsWith('/') ? '/' : '')}`
  if (u.startsWith('/')) return u
  return null
}

/** "the second Add to cart button" → { name: 'Add to cart', role: 'button', nth: 1 } */
export function parseTarget(raw: string): CommandTarget {
  let s = clean(raw).replace(/^(?:on|at)\s+/i, '')
  s = s.replace(/^(?:the|a|an)\s+/i, '')
  let nth: number | undefined
  const ord = /^(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|seventh|eighth|ninth|tenth|last)\s+/i.exec(s)
  // "first name" and "last name" are field names, not positions.
  if (ord && !/^(?:first|last)\s+name\b/i.test(s)) {
    nth = ORDINALS[ord[1].toLowerCase()]
    s = s.slice(ord[0].length)
  }
  let role: TargetRole | undefined
  const lower = s.toLowerCase()
  for (const [re, r] of ROLE_WORDS) {
    const m = re.exec(lower)
    // Keep the word when it is the whole name ("click Search" vs "click the search box").
    if (m && m.index > 0) {
      role = r
      s = s.slice(0, m.index)
      break
    }
  }
  s = clean(s.replace(/^(?:the|a|an)\s+/i, ''))
  return { name: s, ...(role ? { role } : {}), ...(nth !== undefined ? { nth } : {}) }
}

function keyName(s: string): string | null {
  const k = clean(s)
    .toLowerCase()
    .replace(/^(?:the\s+)/, '')
    .replace(/\s+key$/, '')
  if (KEYS[k]) return KEYS[k]
  if (/^[a-z0-9]$/.test(k)) return k
  return null
}

const FILLER = /^(?:(?:ok(?:ay)?|so|now|and|then|please|hey tracewise|tracewise|can you|could you|i want to|let's|lets|go ahead and)[,\s]+)+/i

/** Parse one instruction. Returns null when the grammar does not understand it. */
export function parseCommand(input: string): VoiceCommand | null {
  const text = clean(input.replace(FILLER, '').replace(/\s+please$/i, ''))
  if (!text) return null
  const l = text.toLowerCase()
  let m: RegExpExecArray | null

  // ----- session control -----
  if (/^(?:take (?:a )?)?(?:screenshot|screen shot|snapshot)$|^capture (?:the )?screen$/.test(l)) return { kind: 'screenshot' }
  if (/^pause(?: (?:the )?recording)?$/.test(l)) return { kind: 'pause' }
  if (/^(?:resume|continue|unpause)(?: (?:the )?recording)?$/.test(l)) return { kind: 'resume' }
  if (/^(?:stop|end|finish) (?:the )?(?:recording|session)$/.test(l)) return { kind: 'stop' }

  // ----- notes and failures -----
  if ((m = /^(?:mark (?:this |it |the step )?(?:as )?fail(?:ed|ure)?|this (?:is a |is )?(?:fail(?:s|ed|ure)?|bug)|fail (?:this|the step))(?:[:,.]?\s+(?:because\s+)?(.*))?$/i.exec(text))) return { kind: 'fail', text: clean(m[1] ?? '') }
  if ((m = /^(?:add (?:a |an )?)?(problem|bug|issue|question|idea|suggestion|praise|note|comment)(?:\s+note)?(?:[:,.-]\s*|\s+(?:that\s+)?)(.+)$/i.exec(text))) {
    const body = clean(m[2])
    if (body) return { kind: 'note', tag: TAGS[m[1].toLowerCase()], text: body.charAt(0).toUpperCase() + body.slice(1) }
  }

  // ----- navigation -----
  if (/^(?:go |navigate )?back$/.test(l)) return { kind: 'back' }
  if (/^(?:go |navigate )?forward$/.test(l)) return { kind: 'forward' }
  if (/^(?:reload|refresh)(?: (?:the )?page)?$/.test(l)) return { kind: 'reload' }
  if ((m = /^(?:go to|open|navigate to|visit|load|browse to)\s+(.+)$/i.exec(text))) {
    const url = spokenUrl(m[1])
    if (url) return { kind: 'navigate', url }
    // "open the cart" means the link or button called Cart.
    return { kind: 'click', target: parseTarget(m[1]) }
  }

  // ----- scrolling and waiting -----
  if ((m = /^scroll(?: (?:the )?page)? (up|down)$/.exec(l))) return { kind: 'scroll', direction: m[1] as 'up' | 'down' }
  if (/^scroll (?:to )?(?:the )?top$/.test(l)) return { kind: 'scroll', direction: 'top' }
  if (/^scroll (?:to )?(?:the )?bottom$/.test(l)) return { kind: 'scroll', direction: 'bottom' }
  if ((m = /^scroll to\s+(.+)$/i.exec(text))) return { kind: 'scrollTo', target: parseTarget(m[1]) }
  if ((m = /^wait(?: for)?(?: (\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty))?(?: (second|seconds|sec|secs|s))?$/.exec(l))) {
    const n = m[1] ? (Number(m[1]) || NUMBERS[m[1]] || 1) : 1
    return { kind: 'wait', ms: Math.min(n, 30) * 1000 }
  }

  // ----- assertions -----
  if ((m = /^(?:verify|assert|confirm|make sure|ensure|expect|check that|check if|validate)\s+(?:that\s+)?(.+)$/i.exec(text))) {
    const body = clean(m[1])
    const b = body.toLowerCase()
    let n: RegExpExecArray | null
    if ((n = /^(?:the )?(?:url|address|page address)(?:\s+(?:contains|includes|has|is|equals|ends with)\s+(.+))?$/i.exec(body))) return { kind: 'assertUrl', expected: n[1] ? clean(n[1]).replace(/\s+slash\s+/gi, '/').replace(/^slash\s*/i, '/') : undefined }
    if ((n = /^(?:the )?(.+?)\s+(?:has|contains|shows|has the value|has value|equals|is set to)\s+(?:the value\s+|value\s+)?(.+)$/i.exec(body)) && /\b(field|box|input|value)\b/i.test(b)) return { kind: 'assertValue', target: parseTarget(n[1]), value: spokenValue(n[2]) }
    if ((n = /^(?:the )?(?:text|message|words?)\s+(.+?)(?:\s+(?:is|are)\s+(?:visible|shown|displayed|present|on (?:the )?(?:page|screen)))?$/i.exec(body))) return { kind: 'assertText', text: clean(n[1]) }
    if ((n = /^(?:the )?page (?:shows|contains|displays|has)\s+(.+)$/i.exec(body))) return { kind: 'assertText', text: clean(n[1]) }
    if ((n = /^(.+?)\s+(?:is|are)\s+(?:visible|shown|displayed|present|on (?:the )?(?:page|screen))$/i.exec(body)) || (n = /^(.+?)\s+(?:appears|exists|shows up)$/i.exec(body))) {
      const t = parseTarget(n[1])
      return t.role ? { kind: 'assertVisible', target: t } : { kind: 'assertText', text: t.name }
    }
    if ((n = /^(?:i see|we see|you see|i can see)\s+(.+)$/i.exec(body))) return { kind: 'assertText', text: clean(n[1]) }
    return { kind: 'assertText', text: body }
  }

  // ----- forms -----
  if ((m = /^(?:clear)\s+(?:the\s+)?(.+)$/i.exec(text))) return { kind: 'fill', target: parseTarget(m[1]), value: '' }
  if ((m = /^(?:set|change|fill(?: in)?|fill out|update)\s+(?:the\s+)?(.+?)\s+(?:to|with|as)\s+(.+)$/i.exec(text))) return { kind: 'fill', target: parseTarget(m[1]), value: spokenValue(m[2]) }
  if ((m = /^(?:type|enter|input|write|put|fill(?: in)?|key in)\s+(.+)\s+(?:in|into|inside|on|under|in to)\s+(?:the\s+)?(.+)$/i.exec(text))) return { kind: 'fill', target: parseTarget(m[2]), value: spokenValue(m[1]) }
  if ((m = /^(?:select|choose|pick)\s+(.+?)\s+(?:in|from|for|under)\s+(?:the\s+)?(.+)$/i.exec(text))) return { kind: 'select', target: parseTarget(m[2]), value: spokenValue(m[1]) }
  if ((m = /^(un)?(?:check|tick)\s+(?:the\s+)?(.+)$/i.exec(text))) return { kind: 'check', on: !m[1], target: parseTarget(m[2]) }
  if ((m = /^(?:turn|switch) (on|off)\s+(?:the\s+)?(.+)$/i.exec(text)) || (m = /^(?:turn|switch)\s+(?:the\s+)?(.+?)\s+(on|off)$/i.exec(text))) {
    const on = m[1].toLowerCase() === 'on' || m[2].toLowerCase() === 'on'
    const name = ['on', 'off'].includes(m[1].toLowerCase()) ? m[2] : m[1]
    return { kind: 'check', on, target: parseTarget(name) }
  }
  if ((m = /^(?:type|enter|write)\s+(.+)$/i.exec(text))) return { kind: 'type', value: spokenValue(m[1]) }

  // ----- keys and clicks -----
  if ((m = /^(?:press|hit|push)\s+(.+)$/i.exec(text))) {
    const key = keyName(m[1])
    if (key) return { kind: 'press', key }
    return { kind: 'click', target: parseTarget(m[1]) }
  }
  if ((m = /^(?:submit)(?:\s+(?:the\s+)?(?:form|page))?$/i.exec(text))) return { kind: 'press', key: 'Enter' }
  if ((m = /^(?:double[- ]?click|double[- ]?tap)\s+(?:on\s+)?(.+)$/i.exec(text))) return { kind: 'click', target: parseTarget(m[1]), double: true }
  if ((m = /^(?:click|tap|select|choose|pick|open|expand|follow|hit)\s+(?:on\s+)?(.+)$/i.exec(text))) return { kind: 'click', target: parseTarget(m[1]) }
  return null
}

/** Split "type x into y, then click Login and verify text Products" into separate instructions. */
export function splitInstructions(input: string): string[] {
  return input
    .split(/(?:[.;!?]\s+|,?\s+(?:and then|then|after that|afterwards|next)\s+|,\s+and\s+|\s+and\s+(?=(?:click|tap|type|enter|select|choose|press|verify|check|go|open|scroll|wait|submit|uncheck|fill|navigate|take)\b))/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** Parse everything that was said. `unknown` lists instructions the grammar could not read. */
export function parseCommands(input: string): { commands: VoiceCommand[]; unknown: string[] } {
  const commands: VoiceCommand[] = []
  const unknown: string[] = []
  for (const part of splitInstructions(input)) {
    const c = parseCommand(part)
    if (c) commands.push(c)
    else unknown.push(part)
  }
  return { commands, unknown }
}

/** One line describing a command, for the recorder bar. */
export function describeCommand(c: VoiceCommand): string {
  const t = (x: CommandTarget) => `"${x.name}"${x.role ? ` ${x.role}` : ''}`
  switch (c.kind) {
    case 'navigate':
      return `Open ${c.url}`
    case 'back':
      return 'Go back'
    case 'forward':
      return 'Go forward'
    case 'reload':
      return 'Reload the page'
    case 'click':
      return `${c.double ? 'Double-click' : 'Click'} ${t(c.target)}`
    case 'fill':
      return c.value ? `Enter "${c.value}" in ${t(c.target)}` : `Clear ${t(c.target)}`
    case 'type':
      return `Type "${c.value}"`
    case 'select':
      return `Select "${c.value}" in ${t(c.target)}`
    case 'check':
      return `${c.on ? 'Check' : 'Uncheck'} ${t(c.target)}`
    case 'press':
      return `Press ${c.key}`
    case 'scroll':
      return `Scroll ${c.direction}`
    case 'scrollTo':
      return `Scroll to ${t(c.target)}`
    case 'wait':
      return `Wait ${c.ms / 1000} s`
    case 'assertText':
      return `Verify text "${c.text}"`
    case 'assertVisible':
      return `Verify ${t(c.target)} is visible`
    case 'assertValue':
      return `Verify ${t(c.target)} has "${c.value}"`
    case 'assertUrl':
      return c.expected ? `Verify the URL contains "${c.expected}"` : 'Verify the URL'
    case 'note':
      return `${c.tag === 'note' ? 'Note' : c.tag.charAt(0).toUpperCase() + c.tag.slice(1)}: ${c.text}`
    case 'fail':
      return c.text ? `Mark failed: ${c.text}` : 'Mark failed'
    case 'screenshot':
      return 'Screenshot'
    case 'pause':
      return 'Pause recording'
    case 'resume':
      return 'Resume recording'
    case 'stop':
      return 'Stop recording'
  }
}

/** Examples shown in the help and the recorder bar. */
export const COMMAND_EXAMPLES = [
  'Go to saucedemo.com',
  'Type standard user into Username',
  'Click Login',
  'Click the first Add to cart button',
  'Select Price (low to high) from the sort dropdown',
  'Check Remember me',
  'Press Enter',
  'Verify text Products',
  'Verify the URL contains inventory',
  'Problem: the total is wrong',
  'Mark failed because the cart is empty',
  'Take a screenshot',
]
