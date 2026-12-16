import type { Locator, Step } from './types'

const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/g
const hex4 = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`

/**
 * Quote a string as a single-quoted JS literal. Recorded text comes from the page under
 * test, so every control and line-separator character is escaped, not only quotes.
 */
export function q(value: string): string {
  return `'${String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(CONTROL, hex4)}'`
}

/**
 * Text for a one-line comment in generated code (JS, Java, C#, Python). Line breaks would
 * end the comment and turn the rest into code, so they become spaces; Java also reads
 * \\u escapes inside comments, so a backslash before "u" is split from it.
 */
export function commentText(value: string): string {
  return String(value ?? '')
    .replace(/[\r\n\u2028\u2029\u0085]+/g, ' ')
    .replace(CONTROL, '')
    .replace(/\\u/gi, '\\ u')
    .replace(/\*\//g, '* /')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A value inside a double-quoted CSS attribute selector: [name="value"]. */
export function cssAttr(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n\f]/g, ' ')
}

/** Pick the best locator for a step following the user's preference order. */
export function pickLocator(locators: Locator[], order: Locator['kind'][]): Locator | undefined {
  for (const kind of order) {
    const found = locators.find((l) => l.kind === kind)
    if (found) return found
  }
  return locators[0]
}

/** Render a locator as a Playwright expression rooted at `page`. */
export function locatorToCode(loc: Locator, root = 'page'): string {
  switch (loc.kind) {
    case 'testid':
      return `${root}.getByTestId(${q(loc.value)})`
    case 'role': {
      const opts: string[] = []
      if (loc.name) opts.push(`name: ${q(loc.name)}`)
      if (loc.name && loc.exact) opts.push('exact: true')
      return `${root}.getByRole(${q(loc.role)}${opts.length ? `, { ${opts.join(', ')} }` : ''})`
    }
    case 'label':
      return `${root}.getByLabel(${q(loc.value)})`
    case 'placeholder':
      return `${root}.getByPlaceholder(${q(loc.value)})`
    case 'text':
      return `${root}.getByText(${q(loc.value)})`
    case 'alt':
      return `${root}.getByAltText(${q(loc.value)})`
    case 'title':
      return `${root}.getByTitle(${q(loc.value)})`
    case 'css':
      return `${root}.locator(${q(loc.value)})`
    case 'xpath':
      return `${root}.locator(${q(`xpath=${loc.value}`)})`
    case 'screen':
      return `${root}.mouse /* screen point ${loc.x},${loc.y}${loc.text ? ` "${loc.text}"` : ''} */`
  }
}

/** Registrable-domain comparison (last two labels), used to tell first-party from third-party requests. */
export function sameSite(a: string, b: string): boolean {
  try {
    const site = (u: string) => new URL(u).hostname.split('.').slice(-2).join('.')
    return site(a) === site(b)
  } catch {
    return true
  }
}

/** Short human label for a locator, used in descriptions and the UI. */
export function locatorLabel(loc: Locator | undefined): string {
  if (!loc) return 'element'
  switch (loc.kind) {
    case 'role':
      return loc.name ? `"${loc.name}" ${loc.role}` : `${loc.role}`
    case 'testid':
      return `[${loc.attribute ?? 'data-testid'}=${loc.value}]`
    case 'css':
      return loc.value
    case 'screen':
      return loc.text ? `"${loc.text}"` : `point ${loc.x}, ${loc.y}`
    default:
      return `"${loc.value}"`
  }
}

/** Build a readable default description for a recorded step. */
export function describeStep(step: Pick<Step, 'action' | 'locators' | 'value' | 'secret' | 'key' | 'url' | 'assertion'> & { element?: Step['element'] }): string {
  const picked = pickLocator(step.locators, ['role', 'label', 'placeholder', 'text', 'alt', 'title', 'testid', 'css'])
  // A test id alone reads poorly; prefer the element's accessible name with the id as a hint.
  const named = (picked?.kind === 'testid' || picked?.kind === 'css') && step.element?.name && step.element.name.length <= 60
  const target = named ? `"${step.element!.name}" ${step.element!.role ?? step.element!.tag}${picked!.kind === 'testid' ? ` (${picked!.value})` : ''}` : locatorLabel(picked)
  const value = step.secret ? '••••••' : step.value
  switch (step.action) {
    case 'navigate':
      return `Open ${step.url}`
    case 'click':
      return `Click ${target}`
    case 'dblclick':
      return `Double-click ${target}`
    case 'fill':
      return `Enter ${value ? `"${value}"` : 'text'} in ${target}`
    case 'select':
      return `Select "${value}" in ${target}`
    case 'check':
      return `Check ${target}`
    case 'uncheck':
      return `Uncheck ${target}`
    case 'press':
      return `Press ${step.key} in ${target}`
    case 'upload':
      return `Upload ${value ?? 'a file'} to ${target}`
    case 'assert': {
      const a = step.assertion
      if (!a) return `Verify ${target}`
      if (a.kind === 'url') return `Verify the URL is ${a.expected}`
      if (a.kind === 'text') return `Verify ${target} shows "${a.expected}"`
      if (a.kind === 'value') return `Verify ${target} has value "${a.expected}"`
      if (a.kind === 'api') return `Verify ${a.expected}`
      return `Verify ${target} is visible`
    }
    case 'screenshot':
      return 'Screenshot'
    case 'note':
      return value ?? 'Note'
    case 'fail':
      return value ? `Marked failed: ${value}` : 'Marked failed'
    case 'type':
      return value ? `Type "${value}"` : 'Type text'
    case 'voice':
      return 'Voice note'
  }
}
