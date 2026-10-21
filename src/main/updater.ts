import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { app, dialog, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/api'
import { record } from './audit'
import { BUILD, can } from './license'
import { getSettings, onSettingsChange } from './settings'
import { userPath } from './vault'
import { broadcast } from './windows'

let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'disabled', message: app.isPackaged ? undefined : 'Updates are disabled in development builds.' }

function set(next: UpdateStatus) {
  status = { ...status, ...next }
  broadcast('updates:status', status)
}

export function updateStatus(): UpdateStatus {
  return status
}

/** Compare dotted versions; returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0) ? -1 : 1
  }
  return 0
}

function feedBase(): string {
  const custom = getSettings().enterprise.updateServerUrl
  if (custom && can('onPremUpdates')) return custom.replace(/\/+$/, '')
  if (import.meta.env.MAIN_VITE_UPDATE_URL) return import.meta.env.MAIN_VITE_UPDATE_URL.replace(/\/+$/, '')
  // Community builds update from public GitHub Releases; Pro builds from the commercial download server.
  return BUILD === 'pro' ? 'https://downloads.tracewise.app/pro' : 'https://github.com/abdul712/tracewise/releases/latest/download'
}

/**
 * Minimum-version cutoff: release managers publish `min-version.json` ({"minimum": "0.3.0", "message": "..."})
 * next to the update files. Older builds must update before recording.
 */
async function checkMinimumVersion() {
  try {
    const res = await fetch(`${feedBase()}/min-version.json`, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return
    const body = (await res.json()) as { minimum?: string; message?: string }
    if (body.minimum && compareVersions(app.getVersion(), body.minimum) < 0) {
      set({ state: status.state, required: true, message: body.message ?? `Version ${body.minimum} or later is required. Update to keep using Tracewise.` })
    }
  } catch {
    /* offline */
  }
}

/** Show release notes once after an update was installed. */
export function pendingReleaseNotes(): { version: string; notes: string } | null {
  const file = userPath('last-version.json')
  const current = app.getVersion()
  let previous = ''
  try {
    previous = (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
  } catch {
    /* first run */
  }
  writeFileSync(file, JSON.stringify({ version: current, notes: status.notes }))
  if (!previous || previous === current) return null
  const saved = existsSync(userPath('release-notes.json')) ? (JSON.parse(readFileSync(userPath('release-notes.json'), 'utf8')) as { version: string; notes: string }) : null
  return { version: current, notes: saved?.version === current ? saved.notes : `Tracewise was updated to ${current}.` }
}

/**
 * Signed auto-updates from GitHub Releases (or an enterprise mirror). electron-updater verifies the
 * release signature before installing; staged rollout follows `stagingPercentage` in latest.yml.
 */
export function initUpdater() {
  if (!app.isPackaged) return
  const apply = () => {
    const s = getSettings()
    autoUpdater.allowPrerelease = s.updates.channel === 'beta'
    autoUpdater.channel = s.updates.channel === 'beta' ? 'beta' : 'latest'
    autoUpdater.autoDownload = s.updates.auto
    if (s.enterprise.updateServerUrl && can('onPremUpdates')) autoUpdater.setFeedURL({ provider: 'generic', url: s.enterprise.updateServerUrl })
  }
  apply()
  onSettingsChange(apply)
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
  autoUpdater.on('update-available', (i) => set({ state: autoUpdater.autoDownload ? 'downloading' : 'available', version: i.version }))
  autoUpdater.on('update-not-available', () => set({ state: 'idle', message: status.required ? status.message : 'Tracewise is up to date.' }))
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', message: `${Math.round(p.percent)}%` }))
  autoUpdater.on('update-downloaded', (i) => {
    const notes = typeof i.releaseNotes === 'string' ? i.releaseNotes : Array.isArray(i.releaseNotes) ? i.releaseNotes.map((n) => n.note ?? '').join('\n') : undefined
    if (notes) writeFileSync(userPath('release-notes.json'), JSON.stringify({ version: i.version, notes }))
    set({ state: 'ready', version: i.version, notes })
  })
  autoUpdater.on('error', (err) => set({ state: 'error', message: err.message.split('\n')[0] }))

  const check = () => {
    void autoUpdater.checkForUpdates().catch(() => undefined)
    void checkMinimumVersion()
  }
  setTimeout(check, 10_000)
  setInterval(check, 4 * 60 * 60 * 1000)
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) return status
  await checkMinimumVersion()
  await autoUpdater.checkForUpdates().catch((err: Error) => set({ state: 'error', message: err.message }))
  return status
}

export function installUpdate() {
  if (status.state === 'ready') autoUpdater.quitAndInstall()
}

/** Locked-down networks: run a signed installer copied in by IT, then quit so it can replace the app. */
export async function installOfflinePackage(): Promise<boolean> {
  const { filePaths, canceled } = await dialog.showOpenDialog({
    title: 'Choose the Tracewise update package',
    filters: [{ name: 'Installer', extensions: process.platform === 'win32' ? ['exe', 'msi'] : process.platform === 'darwin' ? ['dmg', 'zip'] : ['AppImage', 'deb'] }],
    properties: ['openFile'],
  })
  if (canceled || !filePaths[0]) return false
  record('update.offline', filePaths[0])
  await shell.openPath(filePaths[0])
  setTimeout(() => app.quit(), 1500)
  return true
}
