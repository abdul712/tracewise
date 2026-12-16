import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { StartSessionInput } from '@shared/api'
import { isBrowserNotice } from '@shared/console'
import { describeStep } from '@shared/locators'
import { redactDeep, redactText } from '@shared/redact'
import type { CaptureEvent, CaptureMode, Locator, NoteTag, Project, RecorderState, Session, Settings, Step, StepAction } from '@shared/types'
import { describeCommand, parseCommands, type CommandResult, type VoiceCommand } from '@shared/voice'
import * as db from '../db'
import { storeMedia } from '../media'
import { BrowserDriver } from './drivers/browser'
import { EmbeddedDriver } from './drivers/embedded'
import type { DriverEvent, DriverHost, DriverResult, Emitted, RecorderDriver } from './drivers/types'
import { CommandError, outline, runCommand, type CommandHost, type PageOutline } from './commands'
import { sanitizeEmitted } from './emitted'
import { ext, type VideoCaptureLike } from '../features'

/** Actions after which the page usually changes, so a screenshot is worth taking in "on change" mode. */
const CHANGES_PAGE = new Set<StepAction>(['navigate', 'click', 'dblclick', 'press', 'assert', 'fail', 'screenshot', 'note', 'upload', 'voice'])
const SETTLE = new Set<StepAction>(['click', 'press', 'navigate', 'dblclick'])
const NAV_SUPPRESS_MS = 2500
const USER_ACTIONS = ['click', 'dblclick', 'fill', 'select', 'check', 'uncheck', 'press', 'upload', 'type']

export function hostAllowed(url: string, allowlist: string[]): boolean {
  if (!allowlist.length) return true
  try {
    const host = new URL(url).hostname
    return allowlist.some((entry) => {
      const e = entry.trim().toLowerCase().replace(/^\*\./, '')
      return e && (host === e || host.endsWith(`.${e}`))
    })
  } catch {
    return false
  }
}

export interface RecorderOptions {
  /** Full session video. */
  video: boolean
  /** Instant replay clips around failures. */
  instantReplay: boolean
  tester: string
  /** Speech-to-text for voice notes; resolves to the transcript. */
  transcribe?: (audio: Buffer, mime: string, sessionId: string) => Promise<string>
}

function createDriver(mode: CaptureMode): RecorderDriver {
  if (mode === 'embedded') return new EmbeddedDriver()
  if (mode === 'screen') return ext.screenDriver()
  return new BrowserDriver()
}

/**
 * Records one session through a driver and turns what the tester does into
 * steps, screenshots, console/network events, video and instant-replay clips.
 *
 * Events: 'state' (RecorderState), 'step' (Step), 'event' (CaptureEvent),
 * 'failure' (Step), 'timebox' (Session), 'ended' (Session), 'command' (CommandResult)
 */
export class RecorderEngine extends EventEmitter {
  private driver: RecorderDriver | null = null
  private session: Session | null = null
  private project: Project | null = null
  private settings!: Settings
  private options!: RecorderOptions
  private steps: Step[] = []
  private video: VideoCaptureLike | null = null
  private lastActionAt = 0
  private lastUrl = ''
  private paused = false
  private pausedAt = 0
  private pausedMs = 0
  private assertMode = false
  private errorCount = 0
  private listening = false
  private secrets = new Set<string>()
  private clipped = new Set<string>()
  private lastClipAt = 0
  private pendingClips: Promise<unknown>[] = []
  private timeboxTimer: NodeJS.Timeout | null = null
  private stopping: Promise<void> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  get isActive(): boolean {
    return this.session !== null
  }

  get currentSession(): Session | null {
    return this.session
  }

  state(): RecorderState {
    const counts = { problem: 0, question: 0, idea: 0, praise: 0, note: 0 } as Record<NoteTag, number>
    for (const s of this.steps) if (s.action === 'note' && s.noteTag) counts[s.noteTag]++
    return {
      sessionId: this.session?.id ?? null,
      status: !this.session ? 'idle' : this.paused ? 'paused' : 'recording',
      mode: this.session?.mode,
      startedAt: this.session?.startedAt ?? null,
      pausedMs: this.pausedMs + (this.paused ? Date.now() - this.pausedAt : 0),
      stepCount: this.steps.filter((s) => !['note', 'voice', 'screenshot'].includes(s.action)).length,
      errorCount: this.errorCount,
      assertMode: this.assertMode,
      lastStep: this.steps[this.steps.length - 1],
      timeboxMin: this.session?.timeboxMin,
      noteCounts: counts,
      listening: this.listening,
    }
  }

  private pushState() {
    this.emit('state', this.state())
  }

  /** Serialise screenshot capture so it stays in step order. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn)
    this.queue = next.catch(() => undefined)
    return next
  }

  async start(input: StartSessionInput, settings: Settings, project: Project | null, options: RecorderOptions): Promise<Session> {
    if (this.session) throw new Error('A session is already recording. Stop it before starting another.')
    this.settings = settings
    this.project = project
    this.options = options
    this.steps = []
    this.errorCount = 0
    this.pausedMs = 0
    this.paused = false
    this.assertMode = false
    this.secrets.clear()
    this.clipped.clear()
    this.pendingClips = []
    const mode = input.mode ?? settings.capture.mode
    this.video = (options.video || options.instantReplay) ? ext.video.create(settings.capture.replayMinutes * 60_000, options.video) : null

    const now = Date.now()
    const session: Session = {
      id: randomUUID(),
      projectId: input.projectId,
      title: input.title.trim() || `Session ${new Date(now).toLocaleString()}`,
      type: input.type,
      mode,
      charter: input.charter,
      timeboxMin: input.timeboxMin,
      storyKey: input.storyKey,
      storyUrl: input.storyUrl,
      storySummary: input.storySummary,
      environment: input.environment,
      build: input.build,
      metadata: input.metadata && Object.keys(input.metadata).length ? input.metadata : undefined,
      tester: options.tester || undefined,
      startUrl: mode === 'screen' ? 'screen://primary' : input.startUrl,
      status: 'recording',
      startedAt: now,
    }

    const driver = createDriver(mode)
    const host: DriverHost = {
      action: (p) => this.onAction(p),
      event: (e) => this.addEvent(e),
      navigated: (url) => this.onNavigated(url),
      frame: (jpeg, ts) => {
        if (!this.paused) this.video?.push(jpeg, ts)
      },
      closed: () => void this.stop(),
    }
    // The session must exist before the driver reports its first events.
    this.session = session
    this.driver = driver
    this.starting = true
    try {
      session.browser = await driver.start({ startUrl: input.startUrl, title: session.title, settings, allowlist: project?.allowlist ?? [], host })
    } catch (err) {
      this.session = null
      this.driver = null
      this.video?.dispose()
      await driver.stop().catch(() => undefined)
      throw err
    } finally {
      this.starting = false
    }
    db.sessions.save(session)
    this.pushState()

    if (session.timeboxMin) {
      this.timeboxTimer = setTimeout(() => this.emit('timebox', session), session.timeboxMin * 60_000)
    }
    this.lastActionAt = Date.now()
    const firstUrl = mode === 'screen' ? 'screen://primary' : driver.currentUrl() || input.startUrl
    await this.addStep({
      action: 'navigate',
      url: firstUrl,
      locators: [],
      description: mode === 'screen' ? 'Start screen recording' : undefined,
    })
    this.lastUrl = firstUrl
    return session
  }

  // ---------- driver callbacks ----------

  private starting = false

  private onNavigated(url: string) {
    // The opening navigation is recorded once, as the first step, after start-up.
    if (this.starting) {
      this.lastUrl = url
      return
    }
    if (!this.session || this.paused || url === this.lastUrl) return
    this.lastUrl = url
    // Navigations right after an action are its consequence, not a new step.
    if (Date.now() - this.lastActionAt < NAV_SUPPRESS_MS) return
    if (!hostAllowed(url, this.project?.allowlist ?? [])) return
    void this.addStep({ action: 'navigate', url, locators: [] })
  }

  /** Runs synchronously when the driver reports an action, so the step exists before the events it causes. */
  private onAction(raw: Emitted) {
    const p = sanitizeEmitted(raw)
    if (!p || !this.session || this.paused) return
    if (p.type === 'assert-cancel') {
      this.assertMode = false
      this.pushState()
      return
    }
    if (p.type === 'toast') {
      this.addEvent({ kind: 'toast', level: 'error', text: `Error message shown: "${p.text}"`, data: { url: p.url }, isFailure: true })
      return
    }
    const url = p.url ?? this.driver?.currentUrl() ?? ''
    if (this.session.mode !== 'screen' && !hostAllowed(url, this.project?.allowlist ?? [])) return
    this.lastActionAt = Date.now()

    if (p.type === 'assert') {
      this.assertMode = false
      void this.addStep({
        action: 'assert',
        locators: p.locators ?? [],
        element: p.element,
        bbox: p.bbox,
        viewport: p.viewport,
        url,
        assertion: { kind: p.kind ?? 'visible', expected: p.expected },
      })
      return
    }

    const action = p.type as StepAction
    if (!USER_ACTIONS.includes(action)) return
    if (p.secret && p.value) this.secrets.add(p.value)

    // Repeated fills of the same field collapse into one step.
    const last = this.steps[this.steps.length - 1]
    if (action === 'fill' && last?.action === 'fill' && sameTarget(last.locators, p.locators ?? [])) {
      last.value = p.secret ? undefined : p.value
      last.description = describeStep({ ...last, value: p.secret ? undefined : p.value })
      last.timestamp = Date.now()
      db.steps.save(last)
      this.emit('step', last)
      return
    }

    void this.addStep(
      {
        action,
        locators: p.locators ?? [],
        element: p.element,
        bbox: p.bbox,
        viewport: p.viewport,
        url,
        value: p.secret ? undefined : p.value,
        secret: p.secret,
        key: p.key,
        description: p.description,
      },
      p.screenshot,
    )
  }

  /** Record a step immediately; its screenshot is captured in order on the queue. */
  private addStep(partial: Partial<Step> & { action: StepAction }, shot?: Buffer): Promise<Step> {
    const session = this.session!
    const now = Date.now()
    const step: Step = {
      id: randomUUID(),
      sessionId: session.id,
      index: this.steps.length,
      action: partial.action,
      description: '',
      locators: partial.locators ?? [],
      element: partial.element,
      value: partial.value,
      secret: partial.secret,
      key: partial.key,
      assertion: partial.assertion,
      noteTag: partial.noteTag,
      url: partial.url ?? this.driver?.currentUrl() ?? '',
      bbox: partial.bbox,
      viewport: partial.viewport,
      status: partial.status ?? (['note', 'screenshot', 'voice'].includes(partial.action) ? 'info' : 'passed'),
      flags: partial.flags ?? [],
      timestamp: now,
      audioId: partial.audioId,
    }
    step.description = partial.description ?? describeStep(step)
    this.steps.push(step)
    db.steps.save(step)
    this.emit('step', step)
    this.pushState()
    if (step.status === 'failed') this.onFailure(step)
    return this.enqueue(() => this.captureScreenshot(step, shot)).then(() => step)
  }

  private async captureScreenshot(step: Step, provided?: Buffer): Promise<void> {
    const session = this.session
    if (!session || !this.driver) return
    try {
      if (provided) {
        step.screenshotId = storeMedia(session.id, 'screenshot', 'image/jpeg', provided, step.id).id
      } else {
        const wantShot = this.settings.capture.screenshotMode === 'every-step' || CHANGES_PAGE.has(step.action)
        if (!wantShot) return
        const shot = await this.driver.screenshot({ settle: SETTLE.has(step.action) })
        if (!shot) return
        step.pageTitle = shot.title
        step.screenshotId = storeMedia(session.id, 'screenshot', shot.mime, shot.data, step.id).id
        if (step.url !== shot.url && session.mode !== 'screen') step.bbox = undefined
      }
      db.steps.save(step)
      this.emit('step', step)
    } catch {
      /* the page may be navigating or closed; the step stays without a screenshot */
    }
  }

  private addEvent(input: DriverEvent) {
    if (!this.session || this.paused) return
    const e = failureRule(input)
    // Failures belong to the last action, not to notes or screenshots taken after it.
    const last = [...this.steps].reverse().find((s) => !['note', 'voice', 'screenshot'].includes(s.action))
    const event: CaptureEvent = {
      ...e,
      text: redactText(e.text, { secrets: [...this.secrets], emails: false }),
      id: randomUUID(),
      sessionId: this.session.id,
      stepId: last?.id,
      timestamp: Date.now(),
    }
    db.events.save(event)
    this.emit('event', event)
    if (!event.isFailure) return
    this.errorCount++
    if (last && Date.now() - last.timestamp < 30_000) {
      const flag = flagFor(event)
      if (!last.flags.includes(flag)) last.flags.push(flag)
      const wasFailed = last.status === 'failed'
      if (event.level === 'error') last.status = 'failed'
      else if (last.status === 'passed') last.status = 'warning'
      db.steps.save(last)
      this.emit('step', last)
      if (!wasFailed && last.status === 'failed') this.onFailure(last)
    }
    this.pushState()
  }

  /** On the first failure of a step: notify, and save an instant-replay clip of the last minutes. */
  private onFailure(step: Step) {
    this.emit('failure', step)
    if (!this.video || !this.options.instantReplay || this.clipped.has(step.id)) return
    if (Date.now() - this.lastClipAt < 15_000) return
    this.clipped.add(step.id)
    this.lastClipAt = Date.now()
    const session = this.session!
    const at = step.timestamp
    const job = new Promise((r) => setTimeout(r, 3000))
      .then(() => this.video?.clip(at - this.settings.capture.replayMinutes * 60_000, Date.now()))
      .then((clip) => {
        if (!clip) return
        storeMedia(session.id, 'clip', 'video/webm', clip.data, step.id, { startedAt: clip.startedAt, durationMs: clip.durationMs, label: `Replay before step ${step.index + 1}` })
        this.emit('step', step)
      })
      .catch(() => undefined)
    this.pendingClips.push(job)
  }

  // ---------- tester commands ----------

  async note(text: string, tag: NoteTag) {
    if (!this.session) return
    await this.addStep({ action: 'note', value: text, noteTag: tag, description: text, status: tag === 'problem' ? 'warning' : 'info' })
  }

  async markFail(text: string) {
    if (!this.session) return
    this.errorCount++
    await this.addStep({ action: 'fail', value: text || undefined, status: 'failed', flags: ['Marked failed by tester'] })
    this.pushState()
  }

  async screenshot() {
    if (!this.session) return
    await this.addStep({ action: 'screenshot', description: 'Screenshot', status: 'info' })
  }

  async assertUrl() {
    if (!this.session || !this.driver || this.session.mode === 'screen') return
    const url = this.driver.currentUrl()
    await this.addStep({ action: 'assert', url, assertion: { kind: 'url', expected: url } })
  }

  async toggleAssert() {
    if (!this.session || this.session.mode === 'screen') return
    this.assertMode = !this.assertMode
    await this.driver?.control({ assertMode: this.assertMode })
    await this.driver?.focus()
    this.pushState()
  }

  /** Save the last N minutes as a clip right now (instant replay hotkey). */
  async saveInstantReplay() {
    if (!this.session || !this.video || !this.options.instantReplay) return
    const session = this.session
    const clip = await this.video.clip(Date.now() - this.settings.capture.replayMinutes * 60_000, Date.now())
    if (!clip) return
    const step = await this.addStep({ action: 'note', noteTag: 'note', description: `Instant replay saved (${Math.round(clip.durationMs / 1000)} s)`, status: 'info' })
    storeMedia(session.id, 'clip', 'video/webm', clip.data, step.id, { startedAt: clip.startedAt, durationMs: clip.durationMs, label: 'Instant replay' })
    this.emit('step', step)
  }

  setListening(on: boolean) {
    this.listening = on
    this.pushState()
  }

  /** Voice note: stored audio plus a transcript filled in when speech-to-text finishes. */
  async voiceNote(audio: Buffer, mime: string, transcript?: string) {
    if (!this.session) return
    const session = this.session
    const media = storeMedia(session.id, 'audio', mime, audio)
    const step = await this.addStep({ action: 'voice', audioId: media.id, description: 'Voice note (transcribing…)', status: 'info', noteTag: 'note' })
    if (transcript !== undefined) {
      // Transcribed on this computer (local speech model).
      const text = redactText(transcript.trim(), { secrets: [...this.secrets], emails: false })
      step.transcript = text
      step.value = text
      step.description = text ? `Voice note: ${text}` : 'Voice note'
      db.steps.save(step)
      this.emit('step', step)
      return
    }
    if (!this.options.transcribe) {
      step.description = 'Voice note'
      db.steps.save(step)
      this.emit('step', step)
      return
    }
    try {
      const text = (await this.options.transcribe(audio, mime, session.id)).trim()
      step.transcript = text
      step.value = text
      step.description = text ? `Voice note: ${text}` : 'Voice note'
    } catch (err) {
      step.description = `Voice note (not transcribed: ${(err as Error).message.slice(0, 80)})`
    }
    db.steps.save(step)
    this.emit('step', step)
  }

  // ---------- voice and typed commands ----------

  private commandHost(): CommandHost {
    return {
      input: this.session?.mode === 'screen' ? undefined : this.driver?.input,
      paused: this.paused,
      currentUrl: () => this.driver?.currentUrl() ?? '',
      note: (text, tag) => this.note(text, tag),
      markFail: (text) => this.markFail(text),
      screenshot: () => this.screenshot(),
      pause: () => this.pause(),
      resume: () => this.resume(),
      stop: () => this.stop(),
      assertUrl: () => this.assertUrl(),
      failedAssert: async (description, kind, expected, reason) => {
        if (!this.session) return
        this.errorCount++
        await this.addStep({ action: 'assert', url: this.driver?.currentUrl(), assertion: { kind, expected }, description, status: 'failed', flags: [reason] })
        this.pushState()
      },
    }
  }

  /** Run commands in order, stopping at the first that fails. Emits 'command'. */
  async executeCommands(commands: VoiceCommand[], text: string, via: CommandResult['via'] = 'grammar'): Promise<CommandResult> {
    if (!this.session) throw new Error('Start a recording session to use voice commands.')
    let done = 0
    const lines: string[] = []
    let ok = true
    for (const cmd of commands) {
      try {
        lines.push(await runCommand(cmd, this.commandHost()))
        done++
        if (!this.session) break
      } catch (err) {
        ok = false
        lines.push(err instanceof CommandError ? err.message : `${describeCommand(cmd)} failed: ${(err as Error).message.split('\n')[0]}`)
        break
      }
    }
    const result: CommandResult = { ok, text, message: ok ? lines.join(' · ') : lines[lines.length - 1], commands, done, via }
    this.emit('command', result)
    return result
  }

  /** Parse what the tester said or typed with the built-in grammar and run it. */
  async command(text: string): Promise<CommandResult> {
    const { commands, unknown } = parseCommands(text)
    if (!commands.length || unknown.length) {
      const result: CommandResult = {
        ok: false,
        text,
        message: unknown.length && commands.length ? `Did not understand "${unknown[0]}". Nothing was done.` : `Did not understand "${text.trim()}". Try "click Sign in" or "type hello into Search".`,
        commands,
        done: 0,
        via: 'grammar',
      }
      this.emit('command', result)
      return result
    }
    return this.executeCommands(commands, text)
  }

  /** The current page's interactive elements and text, for the voice agent. */
  async pageOutline(): Promise<PageOutline | null> {
    if (!this.session || this.session.mode === 'screen') return null
    return outline(this.driver?.input)
  }

  async pause() {
    if (!this.session || this.paused) return
    this.paused = true
    this.pausedAt = Date.now()
    this.session.status = 'paused'
    await this.driver?.control({ paused: true, assertMode: false })
    this.assertMode = false
    this.pushState()
  }

  async resume() {
    if (!this.session || !this.paused) return
    this.pausedMs += Date.now() - this.pausedAt
    this.paused = false
    this.session.status = 'recording'
    await this.driver?.control({ paused: false })
    this.pushState()
  }

  async stop(): Promise<void> {
    if (!this.session) return
    if (this.stopping) return this.stopping
    this.stopping = this.finish().finally(() => {
      this.stopping = null
    })
    return this.stopping
  }

  private async finish() {
    const session = this.session!
    if (this.timeboxTimer) clearTimeout(this.timeboxTimer)
    await this.queue.catch(() => undefined)
    if (this.paused) this.pausedMs += Date.now() - this.pausedAt
    // A stuck driver must never block stopping or quitting.
    const result: DriverResult =
      (await Promise.race([this.driver?.stop().catch((): DriverResult => ({})), new Promise<DriverResult>((r) => setTimeout(() => r({}), 20_000))])) ?? {}
    if (result.localStorage) session.localStorageSnapshot = redactDeep(result.localStorage, { secrets: [...this.secrets] })
    if (result.traceZip) session.traceMediaId = storeMedia(session.id, 'trace', 'application/zip', result.traceZip).id
    if (result.har) session.harMediaId = storeMedia(session.id, 'har', 'application/json', result.har).id

    await Promise.all(this.pendingClips)
    const video = await this.video?.finish().catch(() => null)
    if (video) {
      const item = storeMedia(session.id, 'video', 'video/webm', video.data, undefined, { startedAt: video.startedAt, durationMs: Date.now() - video.startedAt, label: 'Session video' })
      session.videoMediaId = item.id
      session.videoStartedAt = video.startedAt
      for (const s of this.steps) {
        s.videoOffsetMs = Math.max(0, s.timestamp - video.startedAt)
        db.steps.save(s)
      }
    }
    this.video?.dispose()

    session.status = 'ended'
    session.endedAt = Date.now()
    session.stepCount = this.steps.filter((s) => !['note', 'voice', 'screenshot'].includes(s.action)).length
    session.failureCount = this.steps.filter((s) => s.status === 'failed').length
    db.sessions.save(session)
    db.flushDb()

    this.driver = null
    this.video = null
    this.session = null
    this.assertMode = false
    this.paused = false
    this.listening = false
    this.pushState()
    this.emit('ended', session)
  }
}

function sameTarget(a: Locator[], b: Locator[]): boolean {
  const ka = JSON.stringify(a.find((l) => l.kind === 'css'))
  const kb = JSON.stringify(b.find((l) => l.kind === 'css'))
  return ka === kb
}

/**
 * Failure rules every driver's events pass through. Browser notices about the
 * page (policy violations, deprecations) are warnings even when the browser
 * logs them at error level; real console errors keep failing.
 */
export function failureRule<E extends Pick<CaptureEvent, 'kind' | 'level' | 'text' | 'isFailure'>>(e: E): E {
  if (e.kind === 'console' && isBrowserNotice(e.text)) return { ...e, level: 'warning', isFailure: false }
  return e
}

export function flagFor(e: Pick<CaptureEvent, 'kind' | 'text' | 'data'>): string {
  switch (e.kind) {
    case 'network':
      return `HTTP ${e.data?.status} on ${e.data?.method ?? ''} ${pathOf(e.data?.url)}`.replace(/\s+/g, ' ')
    case 'requestfailed':
      return `Request failed: ${pathOf(e.data?.url)}`
    case 'console':
      return `Console error: ${e.text.split('\n')[0].slice(0, 80)}`
    case 'pageerror':
      return `Uncaught ${e.text.split('\n')[0].slice(0, 80)}`
    case 'toast':
      return e.text.slice(0, 100)
    case 'timeout':
      return e.text.split(':')[0]
    case 'visual':
      return `Visual: ${e.text.slice(0, 90)}`
    case 'a11y':
      return `Accessibility: ${e.data?.rule ?? ''}`
    case 'perf':
      return `Performance: ${e.data?.metric ?? ''}`
  }
}

function pathOf(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}
