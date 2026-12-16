import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser, type BrowserContext, type CDPSession, type ConsoleMessage, type Page, type Request, type Response } from 'playwright-core'
import { consoleFails, isBrowserNotice } from '@shared/console'
import { sameSite } from '@shared/locators'
import type { BrowserInfo, Settings } from '@shared/types'
import captureScript from '../capture.js?raw'
import checksScript from '../checks.js?raw'
import { PageChecks } from '../pagechecks'
import type { DriverHost, DriverResult, Emitted, PageInput, RecorderDriver, Screenshot, StartOptions } from './types'

export function osName(): string {
  const map: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }
  return `${map[process.platform] ?? process.platform} ${release()}`
}

const TRACE_HEADERS = ['traceparent', 'traceresponse', 'sentry-trace', 'x-datadog-trace-id', 'x-b3-traceid', 'x-amzn-trace-id', 'x-cloud-trace-context', 'x-trace-id']
const REQUEST_HEADERS = ['x-request-id', 'x-correlation-id', 'request-id', 'cf-ray']

/** Extract a trace id from common tracing headers (W3C, Sentry, Datadog, B3, AWS, GCP). */
export function traceIdFrom(headers: Record<string, string>): { traceId?: string; requestId?: string } {
  let traceId: string | undefined
  for (const h of TRACE_HEADERS) {
    const v = headers[h]
    if (!v) continue
    if (h === 'traceparent' || h === 'traceresponse') traceId = v.split('-')[1]
    else if (h === 'sentry-trace') traceId = v.split('-')[0]
    else if (h === 'x-amzn-trace-id') traceId = /Root=([^;]+)/.exec(v)?.[1] ?? v
    else if (h === 'x-cloud-trace-context') traceId = v.split('/')[0]
    else traceId = v
    break
  }
  const requestId = REQUEST_HEADERS.map((h) => headers[h]).find(Boolean)
  return { traceId, requestId }
}

/**
 * Playwright-driven Chrome/Edge window. Gives full detail: DOM, console,
 * network, traces and stable selectors.
 */
export class BrowserDriver implements RecorderDriver {
  readonly mode = 'browser' as const
  private browser: Browser | null = null
  private context: BrowserContext | null = null
  private activePage: Page | null = null
  private host!: DriverHost
  private settings!: Settings
  private workDir = ''
  private persistent = false
  private attached = new WeakSet<Page>()
  private requestStart = new WeakMap<Request, number>()
  private networkEvents = 0
  private screencast: { page: Page; cdp: CDPSession } | null = null
  private checks!: PageChecks
  private stopped = false
  private paused = false

  async start(opts: StartOptions): Promise<BrowserInfo> {
    this.host = opts.host
    this.settings = opts.settings
    this.checks = new PageChecks(opts.host, opts.settings)
    const s = opts.settings.capture
    this.workDir = mkdtempSync(join(tmpdir(), 'tracewise-'))
    const channel = s.browser === 'chromium' ? undefined : s.browser
    // TRACEWISE_CDP_PORT lets end-to-end tests drive the recorded browser.
    const args = ['--start-maximized', ...(process.env.TRACEWISE_CDP_PORT ? [`--remote-debugging-port=${process.env.TRACEWISE_CDP_PORT}`] : [])]
    const proxy = opts.settings.enterprise.proxy ? { server: opts.settings.enterprise.proxy, bypass: opts.settings.enterprise.proxyBypass } : undefined
    const contextOptions = {
      viewport: null,
      proxy,
      ignoreHTTPSErrors: false,
      recordHar: s.recordHar ? { path: join(this.workDir, 'session.har'), content: 'omit' as const } : undefined,
    }
    try {
      if (s.profileDir) {
        // Reusing a profile keeps the tester's SSO and login state.
        this.persistent = true
        this.context = await chromium.launchPersistentContext(s.profileDir, { channel, headless: false, args, ...contextOptions })
      } else {
        this.browser = await chromium.launch({ channel, headless: false, args, proxy })
        this.context = await this.browser.newContext(contextOptions)
      }
    } catch (err) {
      const name = channel === 'msedge' ? 'Microsoft Edge' : 'Google Chrome'
      const msg = (err as Error).message.split('\n')[0]
      if (/ProcessSingleton|user data directory is already in use/i.test(msg)) throw new Error(`The browser profile is in use. Close ${name} windows using it, then try again.`)
      throw new Error(`Could not start ${name}. Install it, or pick another browser in Settings → Capture. (${msg})`)
    }
    const ctx = this.context
    if (s.recordTrace) await ctx.tracing.start({ screenshots: true, snapshots: true, title: opts.title })

    await ctx.exposeBinding('__twEmit', ({ page }, payload: string | Emitted) => {
      if (this.paused) return
      this.activePage = page
      let p: Emitted
      try {
        p = typeof payload === 'string' ? (JSON.parse(payload) as Emitted) : payload
      } catch {
        return
      }
      this.host.action(p)
      if (!['toast', 'assert-cancel'].includes(p.type)) this.scheduleChecks(page)
    })
    await ctx.addInitScript({ content: `window.__twConfig = ${JSON.stringify({ testIdAttributes: s.testIdAttributes })};` })
    await ctx.addInitScript({ content: captureScript })
    await ctx.addInitScript({ content: checksScript })
    ctx.on('page', (p) => this.attachPage(p))
    for (const p of ctx.pages()) this.attachPage(p)
    if (this.browser) this.browser.on('disconnected', () => this.onClosed())
    else ctx.on('close', () => this.onClosed())

    const page = ctx.pages()[0] ?? (await ctx.newPage())
    this.attachPage(page)
    this.activePage = page
    await this.startScreencast(page)

    try {
      await page.goto(opts.startUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    } catch (err) {
      this.host.event({ kind: 'timeout', level: 'error', text: `Could not open ${opts.startUrl}: ${(err as Error).message.split('\n')[0]}`, isFailure: true })
    }
    let info = { ua: '', w: 0, h: 0 }
    try {
      info = await page.evaluate(() => ({ ua: navigator.userAgent, w: window.innerWidth, h: window.innerHeight }))
    } catch {
      /* page may have navigated away */
    }
    const version = this.browser?.version() ?? /Chrome\/([\d.]+)/.exec(info.ua)?.[1] ?? ''
    return { channel: s.browser, version, userAgent: info.ua, os: osName(), viewport: info.w ? { width: info.w, height: info.h } : undefined }
  }

  private onClosed() {
    if (this.stopped) return
    this.host.closed()
  }

  private attachPage(page: Page) {
    if (this.attached.has(page)) return
    this.attached.add(page)
    this.activePage = page
    page.on('console', (msg) => this.onConsole(page, msg))
    page.on('pageerror', (err) => this.host.event({ kind: 'pageerror', level: 'error', text: `${err.name}: ${err.message}\n${err.stack ?? ''}`.trim(), isFailure: true }))
    page.on('request', (req) => this.requestStart.set(req, Date.now()))
    page.on('response', (res) => this.onResponse(res))
    page.on('requestfailed', (req) => this.onRequestFailed(req))
    page.on('requestfinished', (req) => this.onRequestFinished(req))
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return
      if (this.paused) void this.control({ paused: true })
      const url = frame.url()
      if (url && url !== 'about:blank') this.host.navigated(url)
    })
    page.on('load', () => {
      this.scheduleChecks(page, 1500)
      if (this.activePage === page && this.screencast?.page !== page) void this.startScreencast(page)
    })
    page.on('close', () => {
      if (this.activePage !== page) return
      const next = this.context?.pages().filter((p) => !p.isClosed()).at(-1) ?? null
      this.activePage = next
      if (next) void this.startScreencast(next)
    })
  }

  // ---------- video ----------

  private async startScreencast(page: Page) {
    if (!this.context || this.stopped) return
    if (this.screencast?.page === page) return
    if (this.screencast) {
      await this.screencast.cdp.send('Page.stopScreencast').catch(() => undefined)
      await this.screencast.cdp.detach().catch(() => undefined)
    }
    try {
      const cdp = await this.context.newCDPSession(page)
      cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
        void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
        if (!this.paused) this.host.frame(Buffer.from(f.data, 'base64'), Date.now())
      })
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 })
      this.screencast = { page, cdp }
    } catch {
      this.screencast = null
    }
  }

  // ---------- capture ----------

  private onConsole(page: Page, msg: ConsoleMessage) {
    const type = msg.type()
    if (type !== 'error' && type !== 'warning') return
    const text = msg.text()
    if (this.settings.capture.ignoreConsole.some((needle) => needle && text.includes(needle))) return
    const loc = msg.location()
    // "Failed to load resource" repeats a network event; for third-party URLs it is noise.
    if (/^Failed to load resource/.test(text) && loc.url && !sameSite(loc.url, page.url())) return
    // Browser policy/deprecation notices are warnings even when Chrome logs them at error level.
    const notice = isBrowserNotice(text)
    this.host.event({
      kind: 'console',
      level: type === 'error' && !notice ? 'error' : 'warning',
      text,
      data: { location: loc.url ? `${loc.url}:${loc.lineNumber}` : undefined, url: page.url() },
      isFailure: consoleFails(type, text, this.settings.capture.failOnConsoleError),
    })
  }

  private onResponse(res: Response) {
    const req = res.request()
    const type = req.resourceType()
    const status = res.status()
    // Failures of third-party requests (analytics, telemetry) are noted but do not fail the step.
    const firstParty = sameSite(res.url(), req.frame()?.page().url() || res.url())
    const failing = status >= this.settings.capture.failOnHttpStatus && firstParty
    if (!failing && !['xhr', 'fetch', 'document'].includes(type)) return
    if (!failing && this.networkEvents > 3000) return
    this.networkEvents++
    const started = this.requestStart.get(req)
    const ids = traceIdFrom(res.headers())
    this.host.event({
      kind: 'network',
      level: failing ? 'error' : status >= this.settings.capture.failOnHttpStatus ? 'warning' : 'info',
      text: `${req.method()} ${res.url()} → ${status}`,
      data: { method: req.method(), url: res.url(), status, resourceType: type, durationMs: started ? Date.now() - started : undefined, ...ids },
      isFailure: failing,
    })
  }

  private onRequestFailed(req: Request) {
    const failure = req.failure()?.errorText ?? 'failed'
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(failure)) return
    const firstParty = sameSite(req.url(), req.frame()?.page().url() || req.url())
    this.host.event({
      kind: 'requestfailed',
      level: firstParty ? 'error' : 'warning',
      text: `${req.method()} ${req.url()} failed: ${failure}`,
      data: { method: req.method(), url: req.url(), resourceType: req.resourceType() },
      isFailure: firstParty && ['xhr', 'fetch', 'document', 'script'].includes(req.resourceType()),
    })
  }

  private onRequestFinished(req: Request) {
    const started = this.requestStart.get(req)
    if (!started) return
    const ms = Date.now() - started
    if (ms < this.settings.capture.slowRequestMs) return
    this.host.event({
      kind: 'timeout',
      level: 'warning',
      text: `Slow response: ${req.method()} ${req.url()} took ${(ms / 1000).toFixed(1)} s`,
      data: { method: req.method(), url: req.url(), durationMs: ms },
      isFailure: true,
    })
  }

  // ---------- visual, accessibility and performance checks ----------

  private scheduleChecks(page: Page, delay = 1200) {
    this.checks.schedule((expr) => page.evaluate(expr), () => (page.isClosed() ? '' : page.url()), delay)
  }

  // ---------- commands ----------

  currentUrl(): string {
    return this.activePage && !this.activePage.isClosed() ? this.activePage.url() : ''
  }

  async screenshot({ settle }: { settle: boolean }): Promise<Screenshot | null> {
    const page = this.activePage
    if (!page || page.isClosed()) return null
    if (settle) {
      await page.waitForLoadState('domcontentloaded', { timeout: 3000 }).catch(() => undefined)
      await page.waitForTimeout(350)
    }
    const mask = this.settings.masking.filter((r) => r.kind === 'selector' && r.value.trim()).map((r) => page.locator(r.value))
    const data = await page.screenshot({ type: 'jpeg', quality: 72, mask, maskColor: '#1f1f28', timeout: 5000 })
    return { data, mime: 'image/jpeg', url: page.url(), title: await page.title().catch(() => undefined) }
  }

  async control(cmd: { assertMode?: boolean; paused?: boolean }) {
    if (cmd.paused !== undefined) this.paused = this.checks.paused = cmd.paused
    for (const p of this.context?.pages() ?? []) {
      await p.evaluate((c) => (window as never as { __twControl?: (c: unknown) => void }).__twControl?.(c), cmd).catch(() => undefined)
    }
  }

  async focus() {
    await this.activePage?.bringToFront().catch(() => undefined)
  }

  private page(): Page {
    const page = this.activePage
    if (!page || page.isClosed()) throw new Error('The browser window is closed.')
    return page
  }

  readonly input: PageInput = {
    evaluate: async <T>(expression: string) => (await this.page().evaluate(expression)) as T,
    click: async (x, y, opts) => {
      await this.page().mouse.click(x, y, { clickCount: opts?.double ? 2 : 1 })
    },
    insertText: (text) => this.page().keyboard.insertText(text),
    press: (key) => this.page().keyboard.press(key === 'Space' ? ' ' : key),
    wheel: (dy) => this.page().mouse.wheel(0, dy),
    goto: async (url) => {
      await this.page().goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    },
    history: async (action) => {
      const page = this.page()
      const opts = { waitUntil: 'domcontentloaded' as const, timeout: 30_000 }
      if (action === 'back') await page.goBack(opts)
      else if (action === 'forward') await page.goForward(opts)
      else await page.reload(opts)
    },
    settle: async () => {
      const page = this.page()
      await page.waitForTimeout(300)
      await page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => undefined)
    },
  }

  async stop(): Promise<DriverResult> {
    this.stopped = true
    this.checks.cancel()
    const out: DriverResult = {}
    const ctx = this.context
    if (ctx) {
      try {
        const page = this.activePage && !this.activePage.isClosed() ? this.activePage : null
        if (page) out.localStorage = (await page.evaluate(() => Object.fromEntries(Object.entries(localStorage))).catch(() => undefined)) as Record<string, string> | undefined
        if (this.settings.capture.recordTrace) {
          const tracePath = join(this.workDir, 'trace.zip')
          await ctx.tracing.stop({ path: tracePath })
          out.traceZip = readFileSync(tracePath)
        }
      } catch {
        /* browser already closed by the tester */
      }
      await ctx.close().catch(() => undefined)
      if (this.settings.capture.recordHar) {
        try {
          out.har = readFileSync(join(this.workDir, 'session.har'))
        } catch {
          /* HAR is only written when the context closes cleanly */
        }
      }
    }
    if (!this.persistent) await this.browser?.close().catch(() => undefined)
    rmSync(this.workDir, { recursive: true, force: true })
    this.browser = null
    this.context = null
    this.activePage = null
    return out
  }
}
