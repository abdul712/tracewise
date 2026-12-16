import type { BrowserInfo, CaptureEvent, Locator, Rect, Settings, Step } from '@shared/types'

/** An action reported by a driver (from the page script, OS hooks…). */
export interface Emitted {
  type: string
  locators?: Locator[]
  element?: Step['element']
  bbox?: Rect
  viewport?: { width: number; height: number }
  url?: string
  title?: string
  value?: string
  secret?: boolean
  key?: string
  kind?: 'visible' | 'text' | 'value'
  expected?: string
  text?: string
  description?: string
  /** Screen mode passes the frame captured at the moment of the action. */
  screenshot?: Buffer
  ts?: number
}

export type DriverEvent = Omit<CaptureEvent, 'id' | 'sessionId' | 'timestamp' | 'stepId'>

/** Callbacks from a driver into the session recorder. */
export interface DriverHost {
  action(p: Emitted): void
  event(e: DriverEvent): void
  navigated(url: string): void
  /** A JPEG video frame of what the tester sees. */
  frame(jpeg: Buffer, ts: number): void
  /** The tester closed the browser/window. */
  closed(): void
}

export interface StartOptions {
  startUrl: string
  title: string
  settings: Settings
  allowlist: string[]
  host: DriverHost
}

export interface Screenshot {
  data: Buffer
  mime: string
  url: string
  title?: string
}

export interface DriverResult {
  traceZip?: Buffer
  har?: Buffer
  localStorage?: Record<string, string>
}

/**
 * Real (trusted) input into the recorded page, for voice and typed commands.
 * The page's capture script records what this does like any manual action.
 */
export interface PageInput {
  /** Evaluate an expression in the page's main frame and return the value. */
  evaluate<T = unknown>(expression: string): Promise<T>
  click(x: number, y: number, opts?: { double?: boolean }): Promise<void>
  insertText(text: string): Promise<void>
  /** A key name such as Enter, Tab, Escape, ArrowDown or a single character. */
  press(key: string): Promise<void>
  wheel(deltaY: number): Promise<void>
  goto(url: string): Promise<void>
  history(action: 'back' | 'forward' | 'reload'): Promise<void>
  /** Wait for the page to settle after an action that may navigate. */
  settle(): Promise<void>
}

/** One way of watching the tester: Playwright browser, embedded WebView or the whole screen. */
export interface RecorderDriver {
  readonly mode: 'browser' | 'embedded' | 'screen'
  start(opts: StartOptions): Promise<BrowserInfo>
  currentUrl(): string
  screenshot(opts: { settle: boolean }): Promise<Screenshot | null>
  control(cmd: { assertMode?: boolean; paused?: boolean }): Promise<void>
  focus(): Promise<void>
  /** Drive the page (browser and embedded modes; screen mode has none). */
  readonly input?: PageInput
  stop(): Promise<DriverResult>
}
