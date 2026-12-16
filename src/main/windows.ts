import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, nativeTheme, screen, shell } from 'electron'

let mainWindow: BrowserWindow | null = null
let barWindow: BrowserWindow | null = null

const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'

function rendererUrl(hash = ''): { url?: string; file?: string; hash: string } {
  if (process.env.ELECTRON_RENDERER_URL) return { url: `${process.env.ELECTRON_RENDERER_URL}#${hash}`, hash }
  return { file: join(__dirname, '../renderer/index.html'), hash }
}

/**
 * True for Tracewise's own pages: the dev server in development, otherwise the bundled
 * renderer/index.html (any hash route). Everything else (recorded sites, other local
 * files) is untrusted and gets no IPC, permissions or navigation.
 */
export function isAppUrl(url: string): boolean {
  if (!url) return false
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) {
    try {
      return new URL(url).origin === new URL(dev).origin
    } catch {
      return false
    }
  }
  const index = pathToFileURL(join(__dirname, '../renderer/index.html')).href
  return url.split('#')[0].split('?')[0] === index
}

function load(win: BrowserWindow, hash = '/') {
  const target = rendererUrl(hash)
  if (target.url) void win.loadURL(target.url)
  else void win.loadFile(target.file!, { hash: target.hash })
}

function hardenNavigation(win: BrowserWindow) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!isAppUrl(url)) e.preventDefault()
  })
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
}

const webPreferences = {
  preload: join(__dirname, '../preload/index.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  spellcheck: true,
}

export function createMainWindow(): BrowserWindow {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'Tracewise',
    backgroundColor: isMac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#111116' : '#f7f7fa',
    ...(isMac
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 18 }, vibrancy: 'sidebar' as const, visualEffectState: 'active' as const, transparent: false }
      : {}),
    ...(isWin
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#e8e8ef' : '#1d1d24', height: 48 },
          backgroundMaterial: 'mica' as const,
        }
      : {}),
    webPreferences,
  })
  hardenNavigation(mainWindow)
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })
  load(mainWindow, '/')
  return mainWindow
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function showMainWindow(route?: string) {
  if (!mainWindow) createMainWindow()
  if (mainWindow!.isMinimized()) mainWindow!.restore()
  mainWindow!.show()
  mainWindow!.focus()
  if (route) mainWindow!.webContents.send('nav', route)
}

export const BAR_SIZE = { width: 640, height: 64, expandedHeight: 168 }

export function openRecorderBar(layout: 'floating' | 'docked' | 'minimal' = 'floating'): BrowserWindow {
  if (barWindow && !barWindow.isDestroyed()) {
    barWindow.showInactive()
    return barWindow
  }
  const display = screen.getPrimaryDisplay().workArea
  BAR_SIZE.width = layout === 'minimal' ? 420 : 640
  const x = layout === 'docked' ? display.x + display.width - BAR_SIZE.width - 8 : Math.round(display.x + (display.width - BAR_SIZE.width) / 2)
  const y = layout === 'docked' ? display.y + display.height - BAR_SIZE.height - 8 : display.y + 12
  barWindow = new BrowserWindow({
    width: BAR_SIZE.width,
    height: BAR_SIZE.height,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    title: 'Tracewise recorder',
    backgroundColor: '#00000000',
    webPreferences,
  })
  barWindow.setAlwaysOnTop(true, 'floating')
  barWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  hardenNavigation(barWindow)
  barWindow.once('ready-to-show', () => barWindow?.showInactive())
  barWindow.on('closed', () => {
    barWindow = null
  })
  load(barWindow, '/recorder')
  return barWindow
}

export function getBarWindow(): BrowserWindow | null {
  return barWindow && !barWindow.isDestroyed() ? barWindow : null
}

export function setBarExpanded(expanded: boolean) {
  const bar = getBarWindow()
  if (!bar) return
  const b = bar.getBounds()
  const height = expanded ? BAR_SIZE.expandedHeight : BAR_SIZE.height
  // A bar docked at the bottom grows upwards.
  const docked = b.y > screen.getPrimaryDisplay().workArea.height / 2
  bar.setBounds({ x: b.x, y: docked ? b.y + b.height - height : b.y, width: b.width, height })
}

export function closeRecorderBar() {
  getBarWindow()?.close()
}

/** Send an event to every app window (main + recorder bar). */
export function broadcast(channel: string, payload: unknown) {
  for (const w of [mainWindow, barWindow]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
}
