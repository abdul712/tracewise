import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Video uses the LGPL ffmpeg build that Playwright distributes (MJPEG in, VP8/WebM out).
 * It lives in Playwright's browser cache and is installed on demand.
 */
function cacheDir(): string {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) return process.env.PLAYWRIGHT_BROWSERS_PATH
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Caches', 'ms-playwright')
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'ms-playwright')
  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright')
}

function playwrightRoot(): string {
  return dirname(require.resolve('playwright-core/package.json'))
}

function revision(): string {
  const browsers = JSON.parse(readFileSync(join(playwrightRoot(), 'browsers.json'), 'utf8')) as { browsers: { name: string; revision: string }[] }
  return browsers.browsers.find((b) => b.name === 'ffmpeg')?.revision ?? '1011'
}

export function ffmpegPath(): string {
  const exe = process.platform === 'darwin' ? 'ffmpeg-mac' : process.platform === 'win32' ? 'ffmpeg-win64.exe' : 'ffmpeg-linux'
  return join(cacheDir(), `ffmpeg-${revision()}`, exe)
}

export function hasFfmpeg(): boolean {
  return existsSync(ffmpegPath())
}

/** Download Playwright's ffmpeg (a few MB) with the bundled Playwright CLI. */
export function installFfmpeg(): Promise<void> {
  return new Promise((resolve, reject) => {
    const cli = join(playwrightRoot(), 'cli.js').replace('app.asar', 'app.asar.unpacked')
    const child = spawn(process.execPath, [cli, 'install', 'ffmpeg'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'pipe' })
    let err = ''
    child.stderr.on('data', (d) => (err += String(d)))
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 && hasFfmpeg() ? resolve() : reject(new Error(err.trim() || `ffmpeg install exited with ${code}`))))
  })
}
