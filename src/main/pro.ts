import type { ConnectionTestResult, ExportFormat } from '@shared/api'
import { PRICING_URL } from '@shared/editions'
import type { CaptureEvent, IntegrationId, Run } from '@shared/types'
import type { CommandResult } from '@shared/voice'
import extension from './extension'
import type { ReportData } from './exports'
import type { TrackerConnector } from './integrations/trackers/types'
import type { RecorderEngine } from './recorder/core'
import type { RecorderDriver } from './recorder/drivers/types'

/**
 * Extension point for the commercial build.
 *
 * The public repository is the Community edition (AGPL-3.0). The paid features live in a
 * separate, private package that the Pro build bundles as `@pro` (see `electron.vite.config.ts`).
 * The Community build resolves `@pro` to `pro-stub.ts`, so every slot below is empty and the
 * core falls back to a "needs Tracewise Pro" error.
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

export interface ProContext {
  engine: RecorderEngine
  broadcast(channel: string, payload: unknown): void
}

export interface ProExtension {
  name: string
  /** IPC handlers that replace the Community fallbacks, merged per method. */
  handlers?: Handlers
  /** Desktop startup, after IPC is registered. */
  start?(ctx: ProContext): void
  /** `tracewise://<route>` links the core does not handle (for example the SSO return). */
  deepLink?(route: string, url: URL, ctx: ProContext): boolean
  video?: { available(): boolean; install(): Promise<void>; create(replayMs: number, fullVideo: boolean): VideoCaptureLike }
  screenDriver?(): RecorderDriver
  trackers?: Record<string, () => TrackerConnector>
  integrationTests?: Partial<Record<IntegrationId, () => Promise<ConnectionTestResult>>>
  exportFormats?: Partial<Record<ExportFormat, (d: ReportData, summary?: string) => Promise<{ data: Buffer; mime: string; ext: string }>>>
  observabilityLinks?(events: CaptureEvent[], around: number): Promise<{ name: string; url: string }[]>
  runs?: { replay(sessionId: string, opts?: { attempts?: number; headless?: boolean }): Promise<Run>; runSuite(suiteId: string): Promise<Run> }
  /** Voice agent: free-form spoken requests ("log in as the standard user") become recorded steps. */
  voice?: { agent(text: string, ctx: ProContext): Promise<CommandResult> }
  /** Team roles. Without a team workspace, everything is allowed. */
  permissions?: { can(p: Permission): boolean }
}

export const pro: ProExtension = extension ?? { name: 'Community' }

/** True in the commercial build (the private package is bundled). */
export const isProBuild = extension !== null

export class ProOnlyError extends Error {
  constructor(what: string) {
    super(`${what} ${/s$/.test(what) ? 'are' : 'is'} part of Tracewise Pro. This is the free Community build. See ${PRICING_URL} to get Tracewise Pro.`)
  }
}

export { PRICING_URL }

/** A handler that explains the feature is in the Pro build. */
export const proOnly =
  (what: string): Handler =>
  () => {
    throw new ProOnlyError(what)
  }

export function canDo(p: Permission): boolean {
  return pro.permissions?.can(p) ?? true
}

export function requirePermission(p: Permission) {
  if (!canDo(p)) throw new Error('Your team role cannot do this. Ask a workspace admin.')
}
