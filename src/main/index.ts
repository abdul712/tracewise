import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, globalShortcut, nativeTheme, Notification, session } from 'electron'
import { onBudgetAlert } from './ai'
import { startApiServer } from './api-server'
import { initCrashReporting } from './crash'
import { captureLogs } from './diagnostics'
import { flushDb, openDb } from './db'
import { runHeadless } from './headless'
import { registerIpc } from './ipc'
import { validateOnline } from './license'
import { handleMediaProtocol, registerMediaScheme } from './media'
import { handleModelsProtocol } from './speech'
import { applyNetworkSettings } from './network'
import { loadPlugins, wirePluginEvents } from './plugins'
import { RecorderEngine } from './recorder/core'
import { applyRetention } from './retention'
import { getSecret, hasSecret, setSecret } from './secrets'
import { getSettings, onSettingsChange } from './settings'
import { pro } from './pro'
import { initUpdater } from './updater'
import { startWebhooks } from './webhooks'
import { broadcast, createMainWindow, getBarWindow, isAppUrl, setBarExpanded, showMainWindow } from './windows'
import { bus } from './events'
import { setAppMenu } from './menu'

// Isolated profile for end-to-end tests and side-by-side installs.
if (process.env.TRACEWISE_USER_DATA) app.setPath('userData', process.env.TRACEWISE_USER_DATA)

const headless = process.argv.some((a) => a === '--cli' || a === '--mcp')
const engine = new RecorderEngine()
captureLogs()

// ---------- Headless CLI and MCP server ----------
if (headless) {
  // Never take the single-instance lock here: a second instance that fails it never becomes ready.
  // A running desktop app is detected from its pid file, and the CLI talks to it through the API.
  const other = desktopRunning()
  app.dock?.hide()
  app.whenReady().then(async () => {
    const code = await runHeadless(process.argv, other)
    if (code >= 0) {
      if (!other) flushDb()
      // app.exit() does not flush piped stdout; wait for it.
      process.stdout.write('', () => process.stderr.write('', () => app.exit(code)))
    }
  })
} else {
  if (!app.requestSingleInstanceLock()) app.quit()
  startDesktop()
}

function pidFile() {
  return join(app.getPath('userData'), 'desktop.pid')
}

function desktopRunning(): boolean {
  try {
    const pid = Number(readFileSync(pidFile(), 'utf8'))
    process.kill(pid, 0)
    return pid !== process.pid
  } catch {
    return false
  }
}

/** tracewise://auth (SSO return), tracewise://start (new session from Jira), tracewise://session/<id>. */
function handleDeepLink(raw: string) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (url.protocol !== 'tracewise:') return
  const route = url.hostname || url.pathname.replace(/^\/+/, '').split('/')[0]
  if (route === 'start') {
    showMainWindow(`/?new=1&${url.searchParams.toString()}`)
  } else if (route === 'session') {
    const id = url.pathname.split('/').filter(Boolean).pop()
    if (id && /^[\w-]{1,64}$/.test(id)) showMainWindow(`/session/${id}`)
  } else pro.deepLink?.(route, url, { engine, broadcast })
}

function startDesktop() {
  if (process.defaultApp) app.setAsDefaultProtocolClient('tracewise', process.execPath, [process.argv[1]])
  else app.setAsDefaultProtocolClient('tracewise')

  app.on('second-instance', (_e, argv) => {
    if (argv.some((a) => a === '--cli' || a === '--mcp')) return
    const link = argv.find((a) => a.startsWith('tracewise://'))
    if (link) handleDeepLink(link)
    else showMainWindow()
  })
  app.on('open-url', (e, url) => {
    e.preventDefault()
    if (app.isReady()) handleDeepLink(url)
    else app.once('ready', () => handleDeepLink(url))
  })

  registerMediaScheme()

  /** Global hotkeys are only live while a session is recording. */
  const hotkeys = {
    register() {
      this.unregister()
      const k = getSettings().hotkeys
      const prompt = (kind: 'note' | 'fail' | 'voice') => {
        const bar = getBarWindow()
        if (!bar) return
        if (kind !== 'voice') {
          setBarExpanded(true)
          bar.show()
          bar.focus()
        }
        bar.webContents.send('recorder:prompt', { kind })
      }
      const bind = (accel: string, fn: () => void) => {
        try {
          if (accel) globalShortcut.register(accel, fn)
        } catch {
          /* invalid or taken accelerator: keep the others working */
        }
      }
      bind(k.note, () => prompt('note'))
      bind(k.fail, () => prompt('fail'))
      bind(k.voice, () => prompt('voice'))
      bind(k.command, () => getBarWindow()?.webContents.send('recorder:prompt', { kind: 'command' }))
      bind(k.assert, () => void engine.toggleAssert())
      bind(k.screenshot, () => void engine.screenshot())
      bind(k.replay, () => void engine.saveInstantReplay())
      bind(k.pause, () => void (engine.state().status === 'paused' ? engine.resume() : engine.pause()))
    },
    unregister() {
      globalShortcut.unregisterAll()
    },
  }

  engine.on('state', (s) => broadcast('recorder:state', s))
  engine.on('step', (s) => broadcast('recorder:step', s))
  engine.on('event', (e) => broadcast('recorder:event', e))
  engine.on('command', (r) => broadcast('recorder:command', r))
  wirePluginEvents(engine)
  bus.on('run.progress', (run) => broadcast('runs:progress', run))
  bus.onEvent('run.finished', (run) => broadcast('runs:progress', run))
  onBudgetAlert((spent, budget) => {
    broadcast('notice', { kind: 'warning', text: `AI spend this month is $${spent.toFixed(2)} of your $${budget} budget.` })
    if (Notification.isSupported()) new Notification({ title: 'AI budget alert', body: `$${spent.toFixed(2)} of $${budget} used this month.` }).show()
  })

  const applyTheme = () => {
    const theme = getSettings().appearance.theme
    nativeTheme.themeSource = theme === 'light' ? 'light' : theme === 'dark' || theme === 'high-contrast' ? 'dark' : 'system'
  }

  /** Tokens saved by 0.1 under tracker:<kind> move to integration:<kind>. */
  const migrateSecrets = () => {
    for (const kind of ['jira', 'github', 'linear']) {
      const old = getSecret(`tracker:${kind}`)
      if (old && !hasSecret(`integration:${kind}`)) setSecret(`integration:${kind}`, old)
    }
  }

  app.whenReady().then(async () => {
    writeFileSync(pidFile(), String(process.pid))
    app.on('will-quit', () => rmSync(pidFile(), { force: true }))
    // Microphone (voice notes) and screen capture (screen mode) for Tracewise's own windows only.
    const allowed = ['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen']
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(isAppUrl(details.requestingUrl || wc.getURL()) && allowed.includes(permission))
    })
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => isAppUrl(wc?.getURL() ?? origin) && allowed.includes(permission))
    await openDb()
    migrateSecrets()
    handleMediaProtocol()
    handleModelsProtocol()
    applyTheme()
    await applyNetworkSettings().catch(() => undefined)
    await initCrashReporting().catch(() => undefined)
    let lastApi = JSON.stringify(getSettings().api)
    let lastNet = JSON.stringify(getSettings().enterprise)
    onSettingsChange((s) => {
      broadcast('settings:changed', s)
      applyTheme()
      if (engine.isActive) hotkeys.register()
      if (JSON.stringify(s.api) !== lastApi) {
        lastApi = JSON.stringify(s.api)
        void startApiServer()
      }
      if (JSON.stringify(s.enterprise) !== lastNet) {
        lastNet = JSON.stringify(s.enterprise)
        void applyNetworkSettings()
      }
    })
    setAppMenu()
    registerIpc(engine, hotkeys)
    createMainWindow()
    initUpdater()
    startWebhooks()
    pro.start?.({ engine, broadcast })
    applyRetention()
    setInterval(applyRetention, 6 * 60 * 60 * 1000)
    void startApiServer()
    void loadPlugins()
    void validateOnline().then((info) => broadcast('license:changed', info))
    const link = process.argv.find((a) => a.startsWith('tracewise://'))
    if (link) handleDeepLink(link)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  let quitting = false
  app.on('before-quit', (e) => {
    if (quitting) return
    if (engine.isActive) {
      e.preventDefault()
      quitting = true
      void engine.stop().finally(() => {
        flushDb()
        app.quit()
      })
      return
    }
    flushDb()
  })

  app.on('will-quit', () => globalShortcut.unregisterAll())
}
