/**
 * @tracewise/plugin-sdk: types for Tracewise plugins.
 *
 * A plugin is a folder in <userData>/plugins/<name>/ with a package.json whose
 * "main" points at a CommonJS module exporting `activate(api)`.
 * Plugins run in the main process with full trust, like editor extensions.
 */

export type ID = string

export interface Step {
  id: ID
  sessionId: ID
  index: number
  action: string
  description: string
  url: string
  status: 'passed' | 'failed' | 'warning' | 'info'
  flags: string[]
  timestamp: number
  value?: string
  secret?: boolean
}

export interface Session {
  id: ID
  title: string
  type: 'scripted' | 'exploratory' | 'free'
  startUrl: string
  environment?: string
  build?: string
  metadata?: Record<string, string>
  startedAt: number
  endedAt?: number
  stepCount?: number
  failureCount?: number
}

export interface Defect {
  id: ID
  sessionId: ID
  title: string
  summary: string
  stepsToReproduce: string[]
  expected: string
  actual: string
  severity: 'blocker' | 'critical' | 'major' | 'minor' | 'trivial'
  environment: string
  trackerKey?: string
  trackerUrl?: string
}

export interface SessionData {
  session: Session
  steps: Step[]
  defects: Defect[]
  /** Redacted console/network events. */
  events: { kind: string; level: string; text: string; timestamp: number }[]
}

export interface Exporter {
  id: string
  name: string
  /** File extension without a dot. */
  extension: string
  render(data: SessionData): Promise<string | Uint8Array> | string | Uint8Array
}

export interface TrackerConnector {
  test(): Promise<{ ok: boolean; message: string }>
  meta(projectKey?: string): Promise<{ projects: { key: string; name: string }[]; issueTypes: { id: string; name: string }[] }>
  file(defect: Defect, attachments: { filename: string; mime: string; data: Uint8Array }[], fields: { projectKey?: string; labels?: string[] }): Promise<{ key: string; url: string; attachmentsUploaded: number; warnings: string[] }>
  search(text: string, fields: { projectKey?: string }): Promise<{ key: string; title: string; url: string; status?: string; score: number }[]>
  statuses(keys: string[]): Promise<{ key: string; status: string; resolved: boolean }[]>
  comment(key: string, text: string): Promise<void>
  transitions(key: string): Promise<{ id: string; name: string }[]>
  transition(key: string, id: string): Promise<void>
}

export interface Hooks {
  'on-step': (step: Step) => void | Promise<void>
  'on-failure': (step: Step) => void | Promise<void>
  'on-defect': (defect: Defect) => void | Promise<void>
  'on-export': (e: { sessionId: ID; format: string; path?: string; target?: string }) => void | Promise<void>
  'on-session-end': (session: Session) => void | Promise<void>
}

export interface TracewisePluginApi {
  readonly version: string
  on<K extends keyof Hooks>(hook: K, handler: Hooks[K]): () => void
  registerExporter(exporter: Exporter): void
  registerTracker(id: string, name: string, factory: (config: Record<string, string>) => TrackerConnector): void
  /** Plugin-scoped settings stored in Tracewise. */
  getConfig(): Record<string, string>
  setConfig(values: Record<string, string>): void
  log(...args: unknown[]): void
}

export interface TracewisePlugin {
  activate(api: TracewisePluginApi): void | Promise<void>
  deactivate?(): void | Promise<void>
}
