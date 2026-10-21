import { app } from 'electron'
import { platform, release, arch, totalmem } from 'node:os'
import { getPolicy } from './policy'
import { exportableSettings } from './settings'
import { licenseInfo } from './license'
import * as db from './db'

const logs: string[] = []

/** Keep the last lines of main-process warnings and errors for the diagnostics bundle. */
export function captureLogs() {
  for (const level of ['warn', 'error'] as const) {
    const orig = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      logs.push(`${new Date().toISOString()} ${level.toUpperCase()} ${args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')}`)
      if (logs.length > 300) logs.shift()
      orig(...args)
    }
  }
}

/** Everything the user reviews before sending feedback. No session content, keys or URLs. */
export function diagnosticsBundle(): string {
  const lic = licenseInfo()
  return JSON.stringify(
    {
      app: { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, packaged: app.isPackaged },
      system: { os: `${platform()} ${release()}`, arch: arch(), memoryGb: Math.round(totalmem() / 1e9) },
      license: { edition: lic.edition, status: lic.status },
      policy: getPolicy() ? 'installed' : 'none',
      counts: { sessions: db.sessions.list().length, defects: db.defects.list().length, runs: db.runs.list(1000).length },
      settings: JSON.parse(exportableSettings()),
      recentLogs: logs.slice(-100),
    },
    null,
    2,
  )
}
