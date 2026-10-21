import { randomUUID } from 'node:crypto'
import { BrowserWindow, session as electronSession } from 'electron'
import { sameSite } from '@shared/locators'
import type { BrowserInfo, Settings } from '@shared/types'
import captureScript from '../capture.js?raw'
import checksScript from '../checks.js?raw'
import { PageChecks } from '../pagechecks'
import { osName, traceIdFrom } from './browser'
import type { DriverHost, DriverResult, Emitted, RecorderDriver, Screenshot, StartOptions } from './types'

interface CdpResponse {
  requestId: string
  type: string
  response: { url: string; status: number; headers: Record<string, string> }
}

/**
 * Built-in WebView for quick checks without launching a separate browser.
 * Instrumented through Electron's Chrome DevTools Protocol bridge.
 */
export class EmbeddedDriver implements RecorderDriver {
  readonly mode = 'embedded' as const
  private win: BrowserWindow | null = null
  private host!: DriverHost
  private settings!: Settings
  private checks!: PageChecks
  private stopped = false
  private paused = false
  private requests = new Map<string, { method: string; url: string; type: string; start: number }>()
  private networkEvents = 0

  private send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return this.win!.webContents.debugger.sendCommand(method, params) as Promise<T>
  }

  private async evaluate(expression: string): Promise<unknown> {
    const r = await this.send<{ result?: { value?: unknown }; exceptionDetails?: unknown }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    return r.result?.value
  }

  async start(opts: StartOptions): Promise<BrowserInfo> {
    this.host = opts.host
    this.settings = opts.settings
    this.checks = new PageChecks(opts.host, opts.settings)
    const partition = `tracewise-embedded-${randomUUID()}`
    const ses = electronSession.fromPartition(partition)
    if (opts.settings.enterprise.proxy) await ses.setProxy({ proxyRules: opts.settings.enterprise.proxy, proxyBypassRules: opts.settings.enterprise.proxyBypass })

    this.win = new BrowserWindow({
      width: 1280,
      height: 860,
      title: `${opts.title} · Tracewise`,
      backgroundColor: '#ffffff',
      webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    const wc = this.win.webContents
    wc.setWindowOpenHandler(({ url }) => {
      void wc.loadURL(url)
      return { action: 'deny' }
    })
    this.win.on('closed', () => {
      this.win = null
      if (!this.stopped) this.host.closed()
    })

    // CDP commands only answer once the WebContents has a renderer, so load a blank page first.
    await wc.loadURL('about:blank')
    const t0 = Date.now()
    const dbg = (m: string) => process.env.TRACEWISE_DEBUG && console.log(`[embedded +${Date.now() - t0}ms] ${m}`)
    wc.debugger.attach('1.3')
    dbg('attached')
    wc.debugger.on('message', (_e, method, params) => this.onCdp(method, params as Record<string, unknown>))
    await this.send('Page.enable')
    await this.send('Runtime.enable')
    await this.send('Network.enable')
    await this.send('Log.enable')
    await this.send('Runtime.addBinding', { name: '__twEmit' })
    for (const source of [`window.__twConfig = ${JSON.stringify({ testIdAttributes: opts.settings.capture.testIdAttributes })};`, captureScript, checksScript]) {
      await this.send('Page.addScriptToEvaluateOnNewDocument', { source })
    }
    dbg('domains enabled')
    await this.send('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 })

    // Wait for the DOM, not every subresource (analytics can keep "load" pending).
    const ready = new Promise<void>((resolve) => {
      wc.once('dom-ready', () => resolve())
      setTimeout(resolve, 30_000)
    })
    wc.loadURL(opts.startUrl).catch((err: Error) => {
      if (!/ERR_ABORTED/.test(err.message)) this.host.event({ kind: 'timeout', level: 'error', text: `Could not open ${opts.startUrl}: ${err.message}`, isFailure: true })
    })
    await ready
    const ua = wc.getUserAgent()
    const [w, h] = this.win.getContentSize()
    return { channel: 'embedded', version: process.versions.chrome, userAgent: ua, os: osName(), viewport: { width: w, height: h } }
  }

  private onCdp(method: string, p: Record<string, unknown>) {
    if (this.stopped) return
    switch (method) {
      case 'Runtime.bindingCalled': {
        if (p.name !== '__twEmit' || this.paused) return
        const payload = JSON.parse(p.payload as string) as Emitted
        this.host.action(payload)
        if (!['toast', 'assert-cancel'].includes(payload.type)) this.checks.schedule((e) => this.evaluate(e), () => this.currentUrl())
        return
      }
      case 'Page.screencastFrame': {
        void this.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => undefined)
        const meta = p.metadata as { timestamp?: number }
        if (!this.paused) this.host.frame(Buffer.from(p.data as string, 'base64'), Date.now())
        return
      }
      case 'Page.frameNavigated': {
        const frame = p.frame as { parentId?: string; url: string }
        if (!frame.parentId && frame.url !== 'about:blank') this.host.navigated(frame.url)
        return
      }
      case 'Page.loadEventFired':
        this.checks.schedule((e) => this.evaluate(e), () => this.currentUrl(), 1500)
        return
      case 'Runtime.consoleAPICalled': {
        const type = p.type as string
        if (type !== 'error' && type !== 'warning') return
        const text = ((p.args as { value?: unknown; description?: string }[]) ?? []).map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? ''))).join(' ')
        if (this.settings.capture.ignoreConsole.some((n) => n && text.includes(n))) return
        this.host.event({ kind: 'console', level: type === 'error' ? 'error' : 'warning', text, data: { url: this.currentUrl() }, isFailure: type === 'error' && this.settings.capture.failOnConsoleError })
        return
      }
      case 'Runtime.exceptionThrown': {
        const d = p.exceptionDetails as { text: string; exception?: { description?: string } }
        this.host.event({ kind: 'pageerror', level: 'error', text: d.exception?.description ?? d.text, isFailure: true })
        return
      }
      case 'Network.requestWillBeSent': {
        const req = p.request as { method: string; url: string }
        this.requests.set(p.requestId as string, { method: req.method, url: req.url, type: String(p.type ?? '').toLowerCase(), start: Date.now() })
        return
      }
      case 'Network.responseReceived': {
        const r = p as unknown as CdpResponse
        const type = r.type.toLowerCase()
        const req = this.requests.get(r.requestId)
        const status = r.response.status
        const failing = status >= this.settings.capture.failOnHttpStatus && sameSite(r.response.url, this.currentUrl() || r.response.url)
        if (!failing && !['xhr', 'fetch', 'document'].includes(type)) return
        if (!failing && this.networkEvents++ > 3000) return
        const headers = Object.fromEntries(Object.entries(r.response.headers).map(([k, v]) => [k.toLowerCase(), v]))
        const method = req?.method ?? 'GET'
        this.host.event({
          kind: 'network',
          level: failing ? 'error' : 'info',
          text: `${method} ${r.response.url} → ${status}`,
          data: { method, url: r.response.url, status, resourceType: type, durationMs: req ? Date.now() - req.start : undefined, ...traceIdFrom(headers) },
          isFailure: failing,
        })
        return
      }
      case 'Network.loadingFinished': {
        const req = this.requests.get(p.requestId as string)
        this.requests.delete(p.requestId as string)
        if (!req) return
        const ms = Date.now() - req.start
        if (ms >= this.settings.capture.slowRequestMs) {
          this.host.event({ kind: 'timeout', level: 'warning', text: `Slow response: ${req.method} ${req.url} took ${(ms / 1000).toFixed(1)} s`, data: { method: req.method, url: req.url, durationMs: ms }, isFailure: true })
        }
        return
      }
      case 'Network.loadingFailed': {
        const req = this.requests.get(p.requestId as string)
        this.requests.delete(p.requestId as string)
        const error = String(p.errorText ?? 'failed')
        if (!req || p.canceled || /ERR_ABORTED/.test(error)) return
        this.host.event({
          kind: 'requestfailed',
          level: 'error',
          text: `${req.method} ${req.url} failed: ${error}`,
          data: { method: req.method, url: req.url, resourceType: req.type },
          isFailure: sameSite(req.url, this.currentUrl() || req.url) && ['xhr', 'fetch', 'document', 'script'].includes(req.type),
        })
        return
      }
    }
  }

  currentUrl(): string {
    return this.win && !this.win.isDestroyed() ? this.win.webContents.getURL() : ''
  }

  async screenshot({ settle }: { settle: boolean }): Promise<Screenshot | null> {
    if (!this.win || this.win.isDestroyed()) return null
    if (settle) await new Promise((r) => setTimeout(r, 400))
    const selectors = this.settings.masking.filter((r) => r.kind === 'selector' && r.value.trim()).map((r) => r.value)
    if (selectors.length) await this.evaluate(`window.__twMask && window.__twMask(${JSON.stringify(selectors)}, true)`).catch(() => undefined)
    try {
      const img = await this.win.webContents.capturePage()
      return { data: img.toJPEG(72), mime: 'image/jpeg', url: this.currentUrl(), title: this.win.webContents.getTitle() }
    } finally {
      if (selectors.length) await this.evaluate(`window.__twMask && window.__twMask([], false)`).catch(() => undefined)
    }
  }

  async control(cmd: { assertMode?: boolean; paused?: boolean }) {
    if (cmd.paused !== undefined) this.paused = this.checks.paused = cmd.paused
    if (this.win) await this.evaluate(`window.__twControl && window.__twControl(${JSON.stringify(cmd)})`).catch(() => undefined)
  }

  async focus() {
    this.win?.show()
    this.win?.focus()
  }

  async stop(): Promise<DriverResult> {
    this.stopped = true
    this.checks.cancel()
    const out: DriverResult = {}
    if (this.win && !this.win.isDestroyed()) {
      out.localStorage = (await this.evaluate('Object.fromEntries(Object.entries(localStorage))').catch(() => undefined)) as Record<string, string> | undefined
      try {
        this.win.webContents.debugger.detach()
      } catch {
        /* already detached */
      }
      this.win.destroy()
    }
    this.win = null
    return out
  }
}
