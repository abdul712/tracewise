import type { ConnectionTestResult, ExportFormat } from '@shared/api'
import type { CaptureEvent, IntegrationId, Run } from '@shared/types'
import type { CommandResult } from '@shared/voice'
import extension from './extension'
import type { ReportData } from './exports'
import type { TrackerConnector } from './integrations/trackers/types'
import type { RecorderEngine } from './recorder/core'
import type { RecorderDriver } from './recorder/drivers/types'

/**
 * The feature modules in `./extension`: video, screen recording, replay and suites, team
 * workspaces, extra trackers, test management, sharing and the voice agent. They plug into the
 * core through this one contract: IPC handlers, a startup hook, deep links and a few services.
 * Every build includes them.
 */

export type Handler = (...args: never[]) => unknown
export type Handlers = Record<string, Record<string, Handler>>

export type Permission = 'fileDefects' | 'editTemplates' | 'manageKeys' | 'manageProjects'

export interface VideoCaptureLike {
  push(data: Buffer, ts?: number): void
  clip(fromTs: number, toTs: number): Promise<{ data: Buffer; startedAt: number; durationMs: number } | null>
  finish(): Promise<{ data: Buffer; startedAt: number } | null>
  dispose(): void
}

export interface ExtensionContext {
  engine: RecorderEngine
  broadcast(channel: string, payload: unknown): void
}

export interface Extension {
  name: string
  /** IPC handlers, merged into the core's per method. */
  handlers: Handlers
  /** Desktop startup, after IPC is registered. */
  start(ctx: ExtensionContext): void
  /** `tracewise://<route>` links the core does not handle (for example the SSO return). */
  deepLink(route: string, url: URL, ctx: ExtensionContext): boolean
  video: { available(): boolean; install(): Promise<void>; create(replayMs: number, fullVideo: boolean): VideoCaptureLike }
  screenDriver(): RecorderDriver
  trackers: Record<string, () => TrackerConnector>
  integrationTests: Partial<Record<IntegrationId, () => Promise<ConnectionTestResult>>>
  exportFormats: Partial<Record<ExportFormat, (d: ReportData, summary?: string) => Promise<{ data: Buffer; mime: string; ext: string }>>>
  observabilityLinks(events: CaptureEvent[], around: number): Promise<{ name: string; url: string }[]>
  runs: { replay(sessionId: string, opts?: { attempts?: number; headless?: boolean }): Promise<Run>; runSuite(suiteId: string): Promise<Run> }
  /** Voice agent: free-form spoken requests ("log in as the standard user") become recorded steps. */
  voice: { agent(text: string, ctx: ExtensionContext): Promise<CommandResult> }
  /** Team roles. Without a team workspace, everything is allowed. */
  permissions: { can(p: Permission): boolean }
}

export const ext: Extension = extension

export function canDo(p: Permission): boolean {
  return ext.permissions.can(p)
}

export function requirePermission(p: Permission) {
  if (!canDo(p)) throw new Error('Your team role cannot do this. Ask a workspace admin.')
}
