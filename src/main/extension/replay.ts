import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chromium, type Browser, type Locator as PwLocator, type Page } from 'playwright-core'
import { buildPlan, type Op } from '@shared/codegen'
import { pickLocator, sameSite } from '@shared/locators'
import { consoleFails } from '@shared/console'
import type { Locator, Run, RunStatus, Session, Settings, Step, StepResult } from '@shared/types'
import { parseJsonReply } from '@main/ai/gateway'
import captureScript from '@main/recorder/capture.js?raw'
import { storeMedia } from '@main/media'

import type { Target } from '@shared/codegen/plan'

export interface ReplayOptions {
  settings: Settings
  attempts: number
  heal: boolean
  aiHeal: boolean
  headless: boolean
  /** Values for secret fields, keyed by env var name (TW_PASSWORD…). */
  secrets: Record<string, string>
  /** Treat console errors, HTTP failures and error toasts during a step as a failure. */
  failOnErrors: boolean
  /** Stop after this step (fix verification replays up to the defect). */
  untilStepId?: string
  kind?: Run['kind']
  defectId?: string
  suiteId?: string
  /** Ask a model to pick the right element when every recorded locator fails. */
  aiPick?: (prompt: string) => Promise<string>
}

/** Emits 'progress' (Run) while running. */
export const replayEvents = new EventEmitter()

class StepError extends Error {}

function pwLocator(page: Page, l: Locator): PwLocator | null {
  switch (l.kind) {
    case 'testid':
      return page.locator(`[${l.attribute ?? 'data-testid'}="${l.value.replace(/"/g, '\\"')}"]`)
    case 'role':
      return page.getByRole(l.role as Parameters<Page['getByRole']>[0], l.name ? { name: l.name, exact: l.exact } : undefined)
    case 'label':
      return page.getByLabel(l.value)
    case 'placeholder':
      return page.getByPlaceholder(l.value)
    case 'text':
      return page.getByText(l.value)
    case 'alt':
      return page.getByAltText(l.value)
    case 'title':
      return page.getByTitle(l.value)
    case 'css':
      return page.locator(l.value)
    case 'xpath':
      return page.locator(`xpath=${l.value}`)
    default:
      return null
  }
}

function label(t: Target): string {
  const l = pickLocator(t.locators, ['role', 'label', 'testid', 'placeholder', 'text', 'css'])
  if (!l) return t.name
  if (l.kind === 'role') return `${l.role} "${l.name ?? ''}"`
  if (l.kind === 'screen') return t.name
  return `${l.kind} "${l.value}"`
}

/**
 * Replays a recorded session in a fresh browser, N times, to prove it passes and to flag
 * flaky steps. Broken locators are healed from the other recorded locators, then by AI.
 */
export async function replaySession(session: Session, steps: Step[], opts: ReplayOptions): Promise<Run> {
  const run: Run = {
    id: randomUUID(),
    kind: opts.kind ?? 'replay',
    sessionId: session.id,
    suiteId: opts.suiteId,
    defectId: opts.defectId,
    attempts: opts.attempts,
    status: 'running',
    startedAt: Date.now(),
    results: [],
    flakySteps: [],
    healed: [],
  }
  const progress = () => replayEvents.emit('progress', { ...run, results: [...run.results] })
  if (session.mode === 'screen') {
    run.status = 'error'
    run.error = 'Screen-mode sessions record OS-level clicks and cannot be replayed in a browser.'
    run.endedAt = Date.now()
    return run
  }

  let cut = steps
  if (opts.untilStepId) {
    const idx = steps.findIndex((s) => s.id === opts.untilStepId)
    if (idx >= 0) cut = steps.slice(0, idx + 1)
  }
  const plan = buildPlan(session, cut, { locatorOrder: opts.settings.script.locatorOrder, naming: 'camel', dataDriven: false })
  const missing = plan.envVars.filter((v) => !opts.secrets[v])
  if (missing.length) {
    run.status = 'error'
    run.error = `Set ${missing.join(', ')} in the replay secrets to fill the recorded password fields.`
    run.endedAt = Date.now()
    return run
  }
  const stepById = new Map(steps.map((s) => [s.id, s]))
  const order = opts.settings.script.locatorOrder
  const timeout = opts.settings.replay.stepTimeoutMs
  const channel = opts.settings.capture.browser === 'chromium' ? undefined : opts.settings.capture.browser

  let browser: Browser
  try {
    browser = await chromium.launch({ channel, headless: opts.headless })
  } catch (err) {
    run.status = 'error'
    run.error = `Could not start the browser: ${(err as Error).message.split('\n')[0]}`
    run.endedAt = Date.now()
    return run
  }
  progress()

  const healedCache = new Map<string, Locator>()

  try {
    for (let attempt = 1; attempt <= opts.attempts; attempt++) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 860 } })
      await context.addInitScript({ content: `window.__twConfig = ${JSON.stringify({ testIdAttributes: opts.settings.capture.testIdAttributes })};` })
      await context.addInitScript({ content: captureScript })
      const signals: string[] = []
      await context.exposeBinding('__twEmit', (_src, payload: string) => {
        try {
          const p = JSON.parse(payload) as { type: string; text?: string }
          if (p.type === 'toast') signals.push(`Error message shown: "${p.text}"`)
        } catch {
          /* ignore */
        }
      })
      const page = await context.newPage()
      page.on('response', (r) => {
        const type = r.request().resourceType()
        if (r.status() >= opts.settings.capture.failOnHttpStatus && ['xhr', 'fetch', 'document'].includes(type) && sameSite(r.url(), page.url())) signals.push(`HTTP ${r.status()} on ${r.request().method()} ${new URL(r.url()).pathname}`)
      })
      page.on('console', (m) => {
        if (!consoleFails(m.type(), m.text()) || opts.settings.capture.ignoreConsole.some((n) => n && m.text().includes(n))) return
        // Resource-load errors are covered by the response handler above (first-party only).
        if (/^Failed to load resource/.test(m.text())) return
        signals.push(`Console error: ${m.text().slice(0, 120)}`)
      })
      page.on('pageerror', (e) => signals.push(`Uncaught ${e.name}: ${e.message.slice(0, 120)}`))

      const resolve = async (t: Target, stepId: string): Promise<{ loc: PwLocator; healed?: Locator }> => {
        const usable = t.locators.filter((l) => l.kind !== 'screen')
        const healed = healedCache.get(stepId)
        const ordered: Locator[] = [...(healed ? [healed] : []), ...order.flatMap((k) => usable.filter((l) => l.kind === k).slice(0, 1)), ...usable.filter((l) => !order.includes(l.kind))]
        const primary = ordered[0]
        if (primary) {
          const loc = pwLocator(page, primary)
          if (loc) {
            try {
              await loc.first().waitFor({ state: 'visible', timeout })
              if ((await loc.count()) === 1) return { loc, healed: healed && primary === healed ? healed : undefined }
            } catch {
              /* try the alternatives */
            }
          }
        }
        if (opts.heal) {
          for (const alt of ordered.slice(1)) {
            const loc = pwLocator(page, alt)
            if (!loc) continue
            if ((await loc.count().catch(() => 0)) === 1 && (await loc.isVisible().catch(() => false))) {
              healedCache.set(stepId, alt)
              return { loc, healed: alt }
            }
          }
          if (opts.aiHeal && opts.aiPick) {
            const candidates = (await page.evaluate(() => (window as unknown as { __twCandidates?: () => unknown[] }).__twCandidates?.() ?? [])) as { tag: string; role?: string; name: string; locators: Locator[] }[]
            if (candidates.length) {
              const step = stepById.get(stepId)
              const prompt = [
                `Step: ${step?.description ?? t.name}`,
                `Recorded locators: ${JSON.stringify(usable)}`,
                `Recorded element: ${JSON.stringify(step?.element ?? {})}`,
                'Candidates on the current page:',
                ...candidates.map((c, i) => `${i}. <${c.tag}${c.role ? ` role=${c.role}` : ''}> "${c.name}" ${JSON.stringify(c.locators[0])}`),
              ].join('\n')
              try {
                const pick = parseJsonReply<{ index: number }>(await opts.aiPick(prompt))
                const chosen = candidates[pick.index]
                if (chosen) {
                  const best = pickLocator(chosen.locators, order) ?? chosen.locators[0]
                  const loc = best ? pwLocator(page, best) : null
                  if (best && loc && (await loc.count()) === 1) {
                    healedCache.set(stepId, best)
                    return { loc, healed: best }
                  }
                }
              } catch {
                /* fall through to failure */
              }
            }
          }
        }
        throw new StepError(`Element not found: ${label(t)}`)
      }

      let failed = false
      for (const op of plan.ops) {
        const stepId = 'stepId' in op && op.stepId ? op.stepId : null
        const step = stepId ? stepById.get(stepId) : undefined
        const started = Date.now()
        const result: StepResult = { stepId: stepId ?? `goto:${op.kind === 'goto' ? op.url : ''}`, index: step?.index ?? -1, description: step?.description ?? (op.kind === 'goto' ? `Open ${op.url}` : op.kind), status: 'passed', attempt, durationMs: 0 }
        if (failed) {
          if (stepId) run.results.push({ ...result, status: 'skipped' })
          continue
        }
        if (op.kind === 'comment') continue
        signals.length = 0
        let healedLoc: Locator | undefined
        try {
          const act = async (t: Target, fn: (l: PwLocator) => Promise<unknown>) => {
            const r = await resolve(t, stepId!)
            healedLoc = r.healed
            await fn(r.loc)
          }
          const value = (v: Extract<Op, { kind: 'fill' }>['value']) => (v.kind === 'env' ? opts.secrets[v.name] : v.kind === 'data' ? v.sample : v.value)
          switch (op.kind) {
            case 'goto':
              await page.goto(op.url, { waitUntil: 'domcontentloaded', timeout: Math.max(timeout, 30_000) })
              break
            case 'click':
              await act(op.target, (l) => l.click({ timeout }))
              break
            case 'dblclick':
              await act(op.target, (l) => l.dblclick({ timeout }))
              break
            case 'check':
              await act(op.target, (l) => l.check({ timeout }))
              break
            case 'uncheck':
              await act(op.target, (l) => l.uncheck({ timeout }))
              break
            case 'fill':
              await act(op.target, (l) => l.fill(value(op.value), { timeout }))
              break
            case 'select':
              await act(op.target, (l) => l.selectOption(value(op.value), { timeout }))
              break
            case 'press':
              if (op.target) await act(op.target, (l) => l.press(op.key, { timeout }))
              else await page.keyboard.press(op.key)
              break
            case 'upload':
              throw new StepError('File uploads need a fixture file and are not replayed.')
            case 'expectVisible':
              await act(op.target, async () => undefined)
              break
            case 'expectText':
              await act(op.target, async (l) => {
                const deadline = Date.now() + timeout
                let text = ''
                while (Date.now() < deadline) {
                  text = (await l.innerText().catch(() => '')).trim()
                  if (text.includes(op.expected)) return
                  await page.waitForTimeout(200)
                }
                throw new StepError(`Expected text "${op.expected}", found "${text.slice(0, 80)}"`)
              })
              break
            case 'expectValue':
              await act(op.target, async (l) => {
                const v = await l.inputValue()
                if (v !== op.expected) throw new StepError(`Expected value "${op.expected}", found "${v}"`)
              })
              break
            case 'expectUrl': {
              const norm = (u: string) => u.replace(/\/$/, '')
              await page.waitForURL((u) => norm(u.toString()) === norm(op.url), { timeout }).catch(() => {
                throw new StepError(`Expected URL ${op.url}, found ${page.url()}`)
              })
              break
            }
          }
          await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined)
          await page.waitForTimeout(300)
          if (opts.failOnErrors && signals.length) throw new StepError(signals[0])
          result.status = healedLoc ? 'healed' : 'passed'
          if (healedLoc && stepId && step && !run.healed.some((h) => h.stepId === stepId)) {
            const from = pickLocator(step.locators.filter((l) => l.kind !== 'screen'), order)
            if (from) run.healed.push({ stepId, from, to: healedLoc })
          }
          result.healedLocator = healedLoc
        } catch (err) {
          failed = true
          result.status = 'failed'
          result.error = (err as Error).message.split('\n')[0].replace(/^locator\.\w+: /, '')
          try {
            const shot = await page.screenshot({ type: 'jpeg', quality: 70 })
            result.screenshotId = storeMedia(session.id, 'screenshot', 'image/jpeg', shot, stepId ?? undefined, { label: `Replay failure, attempt ${attempt}` }).id
          } catch {
            /* page closed */
          }
        }
        result.durationMs = Date.now() - started
        if (stepId || result.status === 'failed') run.results.push(result)
        progress()
      }
      await context.close().catch(() => undefined)
    }
  } finally {
    await browser.close().catch(() => undefined)
  }

  // Verdict: a step that failed in every attempt fails the run; mixed results are flaky.
  const byStep = new Map<string, Set<StepResult['status']>>()
  for (const r of run.results) {
    if (r.status === 'skipped') continue
    const set = byStep.get(r.stepId) ?? new Set()
    set.add(r.status === 'healed' ? 'passed' : r.status)
    byStep.set(r.stepId, set)
  }
  const failedEverywhere: string[] = []
  for (const [stepId, set] of byStep) {
    if (set.has('failed') && set.has('passed')) run.flakySteps.push(stepId)
    else if (set.has('failed')) failedEverywhere.push(stepId)
  }
  const attemptFailed = new Set(run.results.filter((r) => r.status === 'failed').map((r) => r.attempt))
  let status: RunStatus = 'passed'
  if (failedEverywhere.length && attemptFailed.size === opts.attempts) status = 'failed'
  else if (attemptFailed.size) status = 'flaky'
  run.status = status
  run.endedAt = Date.now()
  progress()
  return run
}
