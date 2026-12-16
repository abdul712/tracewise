import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { Step } from '@shared/types'
import { record } from './audit'
import { bus } from './events'
import { reportData } from './exports'
import { registerTracker } from './integrations/trackers'
import type { TrackerConnector } from './integrations/trackers/types'
import { getSettings, updateSettings } from './settings'
import { userPath } from './vault'

type Handler = (payload: unknown) => unknown

interface Exporter {
  id: string
  name: string
  extension: string
  plugin: string
  render(data: unknown): Promise<string | Uint8Array> | string | Uint8Array
}

export interface PluginInfo {
  id: string
  name: string
  version: string
  path: string
  enabled: boolean
  error?: string
  exporters: string[]
  trackers: string[]
}

const HOOK_EVENTS = { 'on-step': 'step.recorded', 'on-failure': 'step.failed', 'on-defect': 'defect.filed', 'on-export': 'export.created', 'on-session-end': 'session.ended' } as const

const loaded = new Map<string, { info: PluginInfo; dispose: (() => void)[]; module?: { deactivate?: () => unknown } }>()
export const exporters = new Map<string, Exporter>()
export const pluginTrackers = new Map<string, string>()

export const pluginsDir = () => userPath('plugins')

function configFile(id: string) {
  return join(pluginsDir(), id, '.tracewise-config.json')
}

function readInfo(dir: string, id: string): Omit<PluginInfo, 'enabled' | 'exporters' | 'trackers'> & { main: string } {
  const pkgPath = join(dir, 'package.json')
  const pkg = existsSync(pkgPath) ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string; main?: string; tracewise?: { displayName?: string } }) : {}
  return { id, name: pkg.tracewise?.displayName ?? pkg.name ?? id, version: pkg.version ?? '0.0.0', path: dir, main: join(dir, pkg.main ?? 'index.js') }
}

async function activate(id: string) {
  const dir = join(pluginsDir(), id)
  const meta = readInfo(dir, id)
  const info: PluginInfo = { id, name: meta.name, version: meta.version, path: dir, enabled: true, exporters: [], trackers: [] }
  const dispose: (() => void)[] = []
  loaded.set(id, { info, dispose })
  try {
    // Plugins are user-installed CommonJS modules with full trust.
    const mod = require(meta.main) as { activate: (api: unknown) => unknown; deactivate?: () => unknown }
    loaded.get(id)!.module = mod
    const api = {
      version: app.getVersion(),
      on(hook: keyof typeof HOOK_EVENTS, handler: Handler) {
        const event = HOOK_EVENTS[hook]
        if (!event) throw new Error(`Unknown hook ${hook}`)
        const wrapped = (p: unknown) => {
          try {
            void Promise.resolve(handler(p)).catch((e) => console.warn(`[plugin ${id}]`, e))
          } catch (e) {
            console.warn(`[plugin ${id}]`, e)
          }
        }
        bus.on(event, wrapped)
        const off = () => bus.off(event, wrapped)
        dispose.push(off)
        return off
      },
      registerExporter(e: Omit<Exporter, 'plugin'>) {
        exporters.set(`${id}:${e.id}`, { ...e, plugin: id })
        info.exporters.push(e.name)
        dispose.push(() => exporters.delete(`${id}:${e.id}`))
      },
      registerTracker(tid: string, name: string, factory: (config: Record<string, string>) => TrackerConnector) {
        registerTracker(`plugin:${id}:${tid}`, () => factory(api.getConfig()))
        pluginTrackers.set(`plugin:${id}:${tid}`, name)
        info.trackers.push(name)
      },
      getConfig(): Record<string, string> {
        try {
          return JSON.parse(readFileSync(configFile(id), 'utf8')) as Record<string, string>
        } catch {
          return {}
        }
      },
      setConfig(values: Record<string, string>) {
        writeFileSync(configFile(id), JSON.stringify(values, null, 2))
      },
      log: (...args: unknown[]) => console.log(`[plugin ${id}]`, ...args),
    }
    await mod.activate(api)
  } catch (err) {
    info.error = (err as Error).message
    info.enabled = false
  }
}

/** Load every enabled plugin from <userData>/plugins. */
export async function loadPlugins() {
  mkdirSync(pluginsDir(), { recursive: true })
  const enabled = new Map(getSettings().plugins.map((p) => [p.id, p.enabled]))
  for (const id of readdirSync(pluginsDir(), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    if (enabled.get(id) === false) {
      const meta = readInfo(join(pluginsDir(), id), id)
      loaded.set(id, { info: { id, name: meta.name, version: meta.version, path: meta.path, enabled: false, exporters: [], trackers: [] }, dispose: [] })
      continue
    }
    await activate(id)
  }
}

export function listPlugins(): PluginInfo[] {
  return [...loaded.values()].map((p) => p.info)
}

export async function setPluginEnabled(id: string, enabled: boolean) {
  // Only a folder that is directly inside the plugins folder: no paths, no "..".
  if (typeof id !== 'string' || !/^[\w@.-]+$/.test(id) || id.startsWith('.') || !existsSync(join(pluginsDir(), id))) throw new Error('Unknown plugin.')
  const others = getSettings().plugins.filter((p) => p.id !== id)
  updateSettings({ plugins: [...others, { id, enabled }] })
  const p = loaded.get(id)
  if (!enabled && p) {
    for (const d of p.dispose) d()
    await Promise.resolve(p.module?.deactivate?.()).catch(() => undefined)
    p.info.enabled = false
    record('plugin.disable', id)
  } else if (enabled) {
    await activate(id)
    record('plugin.enable', id)
  }
}

export async function runExporter(key: string, sessionId: string): Promise<{ data: Buffer; ext: string }> {
  const e = exporters.get(key)
  if (!e) throw new Error('Exporter not found.')
  const d = reportData(sessionId)
  const out = await e.render({ session: d.session, steps: d.steps, defects: d.defects, events: d.events })
  return { data: typeof out === 'string' ? Buffer.from(out) : Buffer.from(out), ext: e.extension }
}

// Pipe recorder events into the plugin hooks.
export function wirePluginEvents(engine: NodeJS.EventEmitter) {
  engine.on('step', (s: Step) => bus.emitEvent('step.recorded', s))
  engine.on('failure', (s: Step) => bus.emitEvent('step.failed', s))
}
