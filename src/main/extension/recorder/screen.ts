import { dirname, join } from 'node:path'
import { BrowserWindow, desktopCapturer, ipcMain, nativeImage, screen, session, systemPreferences } from 'electron'
import type { BrowserInfo, Settings } from '@shared/types'
import { osName } from '@main/recorder/drivers/browser'
import type { DriverHost, DriverResult, RecorderDriver, Screenshot, StartOptions } from '@main/recorder/drivers/types'

type Uiohook = typeof import('uiohook-napi')
type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>

interface Frame {
  data: Buffer
  ts: number
  width: number
  height: number
}

let displayMediaHandlerInstalled = false
let screenCaptureActive = false

/** Let the hidden capture window read the primary screen without a picker, only while screen mode records. */
function installDisplayMediaHandler() {
  if (displayMediaHandlerInstalled) return
  displayMediaHandlerInstalled = true
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    if (!screenCaptureActive) return callback({})
    void desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      const primary = screen.getPrimaryDisplay()
      callback({ video: sources.find((s) => s.display_id === String(primary.id)) ?? sources[0] })
    })
  })
}

/** Map uiohook key codes to characters for a US layout; anything else is recorded as a key press. */
function keyTable(UiohookKey: Uiohook['UiohookKey']) {
  const map = new Map<number, [string, string]>()
  for (const [name, code] of Object.entries(UiohookKey)) {
    if (/^[A-Z]$/.test(name)) map.set(code, [name.toLowerCase(), name])
    if (/^[0-9]$/.test(name)) map.set(code, [name, ')!@#$%^&*('[Number(name)]])
  }
  const punct: [keyof Uiohook['UiohookKey'], string, string][] = [
    ['Space', ' ', ' '],
    ['Comma', ',', '<'],
    ['Period', '.', '>'],
    ['Slash', '/', '?'],
    ['Semicolon', ';', ':'],
    ['Quote', "'", '"'],
    ['BracketLeft', '[', '{'],
    ['BracketRight', ']', '}'],
    ['Backslash', '\\', '|'],
    ['Minus', '-', '_'],
    ['Equal', '=', '+'],
    ['Backquote', '`', '~'],
  ]
  for (const [name, a, b] of punct) if (UiohookKey[name] !== undefined) map.set(UiohookKey[name] as number, [a, b])
  return map
}

function keyName(UiohookKey: Uiohook['UiohookKey'], code: number): string {
  return Object.entries(UiohookKey).find(([, v]) => v === code)?.[0] ?? `Key${code}`
}

/**
 * Screen mode for desktop apps, mobile mirroring or anything outside a browser:
 * OS-level screen frames, global mouse and keyboard events, and OCR for step names.
 */
export class ScreenDriver implements RecorderDriver {
  readonly mode = 'screen' as const
  private host!: DriverHost
  private settings!: Settings
  private capture: BrowserWindow | null = null
  private latest: Frame | null = null
  private hook: Uiohook | null = null
  private ocr: TesseractWorker | null = null
  private typed = ''
  private paused = false
  private stopped = false
  private keys = new Map<number, [string, string]>()
  private onFrame = (e: Electron.IpcMainEvent, data: ArrayBuffer, ts: number, width: number, height: number) => {
    // Frames come only from this recorder's own capture window.
    if (!this.capture || e.sender !== this.capture.webContents || !(data instanceof ArrayBuffer)) return
    const frame = { data: Buffer.from(data), ts, width, height }
    this.latest = frame
    if (!this.paused) this.host.frame(frame.data, ts)
  }

  async start(opts: StartOptions): Promise<BrowserInfo> {
    this.host = opts.host
    this.settings = opts.settings
    if (process.platform === 'darwin') {
      if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
        // Triggers the system prompt the first time.
        await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => undefined)
        if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') {
          throw new Error('Screen mode needs Screen Recording permission. Allow Tracewise in System Settings → Privacy & Security → Screen Recording, then restart Tracewise.')
        }
      }
      if (!systemPreferences.isTrustedAccessibilityClient(true)) {
        throw new Error('Screen mode needs Accessibility permission to see clicks and typing. Allow Tracewise in System Settings → Privacy & Security → Accessibility, then try again.')
      }
    }

    installDisplayMediaHandler()
    screenCaptureActive = true
    ipcMain.on('screen:frame', this.onFrame)
    this.capture = new BrowserWindow({
      show: false,
      webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false },
    })
    const target = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}#/screen-capture` : null
    if (target) await this.capture.loadURL(target)
    else await this.capture.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/screen-capture' })

    // Wait for the first frame so the opening step has a screenshot.
    for (let i = 0; i < 40 && !this.latest; i++) await new Promise((r) => setTimeout(r, 100))
    if (!this.latest) throw new Error('Could not capture the screen. Check screen recording permissions.')

    const tesseract = await import('tesseract.js')
    const langPath = dirname(require.resolve('@tesseract.js-data/eng/package.json')).replace('app.asar', 'app.asar.unpacked') + '/4.0.0_best_int'
    this.ocr = await tesseract.createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true })

    this.hook = await import('uiohook-napi')
    this.keys = keyTable(this.hook.UiohookKey)
    this.hook.uIOhook.on('mousedown', (e) => void this.onClick(e.x, e.y, e.clicks))
    this.hook.uIOhook.on('keydown', (e) => this.onKey(e.keycode, e.shiftKey, e.ctrlKey || e.metaKey, e.altKey))
    this.hook.uIOhook.start()

    const d = screen.getPrimaryDisplay()
    return { channel: 'screen', version: osName(), userAgent: '', os: osName(), viewport: { width: d.size.width, height: d.size.height } }
  }

  /** Points from the OS hook → pixel coordinates in the captured frame. */
  private toFrame(x: number, y: number): { x: number; y: number } | null {
    if (!this.latest) return null
    let dip = { x, y }
    if (process.platform === 'win32') dip = screen.screenToDipPoint({ x, y })
    const d = screen.getPrimaryDisplay()
    const b = d.bounds
    if (dip.x < b.x || dip.y < b.y || dip.x > b.x + b.width || dip.y > b.y + b.height) return null
    return { x: ((dip.x - b.x) / b.width) * this.latest.width, y: ((dip.y - b.y) / b.height) * this.latest.height }
  }

  private ownWindowAt(x: number, y: number): boolean {
    const dip = process.platform === 'win32' ? screen.screenToDipPoint({ x, y }) : { x, y }
    return BrowserWindow.getAllWindows().some((w) => {
      if (!w.isVisible() || w === this.capture) return false
      const r = w.getBounds()
      return dip.x >= r.x && dip.x <= r.x + r.width && dip.y >= r.y && dip.y <= r.y + r.height
    })
  }

  private flushTyped() {
    if (!this.typed) return
    const value = this.typed
    this.typed = ''
    const show = this.settings.capture.screenRecordKeys
    this.host.action({ type: 'type', value: show ? value : undefined, secret: !show, description: show ? `Type "${value}"` : 'Type text', locators: [] })
  }

  private onKey(code: number, shift: boolean, mod: boolean, alt: boolean) {
    if (this.paused || !this.hook) return
    const K = this.hook.UiohookKey
    const ch = this.keys.get(code)
    if (ch && !mod && !alt) {
      this.typed += shift ? ch[1] : ch[0]
      return
    }
    if (code === K.Backspace) {
      this.typed = this.typed.slice(0, -1)
      return
    }
    if ([K.Shift, K.ShiftRight, K.Ctrl, K.CtrlRight, K.Alt, K.AltRight, K.Meta, K.MetaRight].includes(code as never)) return
    this.flushTyped()
    const name = keyName(K, code)
    const combo = [mod ? (process.platform === 'darwin' ? 'Meta' : 'Control') : '', alt ? 'Alt' : '', shift ? 'Shift' : '', name].filter(Boolean).join('+')
    // Tracewise's own recording hotkeys are not steps.
    const own = Object.values(this.settings.hotkeys).some((h) => h.replace('CommandOrControl', process.platform === 'darwin' ? 'Meta' : 'Control').toLowerCase() === combo.toLowerCase())
    if (own) return
    if (name === 'Enter' || name === 'Tab' || name === 'Escape' || mod) this.host.action({ type: 'press', key: combo, locators: [], description: `Press ${combo}` })
  }

  private async onClick(x: number, y: number, clicks: number) {
    if (this.paused || this.stopped || !this.latest || this.ownWindowAt(x, y)) return
    const point = this.toFrame(x, y)
    if (!point) return
    this.flushTyped()
    const before = this.latest
    const label = await this.readLabel(before, point).catch(() => null)
    // The screenshot shows the result of the click.
    await new Promise((r) => setTimeout(r, 450))
    const after = this.latest ?? before
    const box = label?.box ?? { x: point.x - 14, y: point.y - 14, width: 28, height: 28 }
    this.host.action({
      type: clicks > 1 ? 'dblclick' : 'click',
      locators: [{ kind: 'screen', x: Math.round(point.x), y: Math.round(point.y), text: label?.text }],
      description: label?.text ? `${clicks > 1 ? 'Double-click' : 'Click'} "${label.text}"` : `${clicks > 1 ? 'Double-click' : 'Click'} at ${Math.round(point.x)}, ${Math.round(point.y)}`,
      bbox: box,
      viewport: { width: after.width, height: after.height },
      screenshot: after.data,
      url: 'screen://primary',
    })
  }

  /** OCR a strip around the click and return the line of text under (or nearest to) the pointer. */
  private async readLabel(frame: Frame, p: { x: number; y: number }): Promise<{ text: string; box: { x: number; y: number; width: number; height: number } } | null> {
    if (!this.ocr) return null
    const w = Math.round(Math.min(frame.width, 520))
    const h = Math.round(Math.min(frame.height, 120))
    const left = Math.max(0, Math.min(frame.width - w, Math.round(p.x - w / 2)))
    const top = Math.max(0, Math.min(frame.height - h, Math.round(p.y - h / 2)))
    const crop = nativeImage.createFromBuffer(frame.data).crop({ x: left, y: top, width: w, height: h })
    const { data } = await this.ocr.recognize(crop.toPNG(), {}, { blocks: true })
    type Word = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
    const lines: { words: Word[] }[] = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((para) => para.lines.map((l) => ({ words: l.words as Word[] }))))
    const px = p.x - left
    const py = p.y - top
    let best: { words: Word[]; dist: number } | null = null
    for (const line of lines) {
      const words = line.words.filter((wd) => wd.confidence > 55 && /[\p{L}\p{N}]/u.test(wd.text))
      if (!words.length) continue
      const x0 = Math.min(...words.map((wd) => wd.bbox.x0))
      const x1 = Math.max(...words.map((wd) => wd.bbox.x1))
      const y0 = Math.min(...words.map((wd) => wd.bbox.y0))
      const y1 = Math.max(...words.map((wd) => wd.bbox.y1))
      const dx = px < x0 ? x0 - px : px > x1 ? px - x1 : 0
      const dy = py < y0 ? y0 - py : py > y1 ? py - y1 : 0
      const dist = Math.hypot(dx, dy)
      if (dist < 50 && (!best || dist < best.dist)) best = { words, dist }
    }
    if (!best) return null
    // Keep the words close to the pointer horizontally (a button label, not the whole toolbar).
    const near = best.words.filter((wd) => Math.abs((wd.bbox.x0 + wd.bbox.x1) / 2 - px) < 160)
    const words = near.length ? near : best.words
    const text = words.map((wd) => wd.text).join(' ').trim().slice(0, 60)
    const x0 = Math.min(...words.map((wd) => wd.bbox.x0))
    const y0 = Math.min(...words.map((wd) => wd.bbox.y0))
    const x1 = Math.max(...words.map((wd) => wd.bbox.x1))
    const y1 = Math.max(...words.map((wd) => wd.bbox.y1))
    return { text, box: { x: left + x0 - 4, y: top + y0 - 4, width: x1 - x0 + 8, height: y1 - y0 + 8 } }
  }

  currentUrl(): string {
    return 'screen://primary'
  }

  async screenshot({ settle }: { settle: boolean }): Promise<Screenshot | null> {
    if (settle) await new Promise((r) => setTimeout(r, 400))
    if (!this.latest) return null
    return { data: this.latest.data, mime: 'image/jpeg', url: 'screen://primary' }
  }

  async control(cmd: { assertMode?: boolean; paused?: boolean }) {
    if (cmd.paused !== undefined) {
      this.paused = cmd.paused
      if (cmd.paused) this.typed = ''
    }
  }

  async focus() {
    /* nothing to focus: the tester works in their own apps */
  }

  async stop(): Promise<DriverResult> {
    this.stopped = true
    this.flushTyped()
    try {
      this.hook?.uIOhook.stop()
    } catch {
      /* not started */
    }
    this.hook?.uIOhook.removeAllListeners()
    ipcMain.removeListener('screen:frame', this.onFrame)
    screenCaptureActive = false
    if (this.capture && !this.capture.isDestroyed()) this.capture.destroy()
    this.capture = null
    await this.ocr?.terminate().catch(() => undefined)
    this.ocr = null
    return {}
  }
}
