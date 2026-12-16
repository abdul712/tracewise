import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import { getSettings } from './settings'

/**
 * Opt-in, anonymous feature counts (Aptabase). Nothing is sent unless the user
 * turns on analytics in Settings → Privacy AND the build has an app key.
 * Never includes session content, URLs, keys or personal data.
 */
const KEY = import.meta.env.MAIN_VITE_APTABASE_KEY
const sessionId = randomUUID()

export function track(event: string, props: Record<string, string | number | boolean> = {}) {
  if (!KEY || !getSettings().privacy.analytics) return
  const region = KEY.split('-')[1]?.toLowerCase() === 'us' ? 'us' : 'eu'
  void fetch(`https://${region}.aptabase.com/api/v0/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'App-Key': KEY },
    body: JSON.stringify([
      {
        timestamp: new Date().toISOString(),
        sessionId,
        eventName: event,
        systemProps: { osName: process.platform, appVersion: app.getVersion(), sdkVersion: 'tracewise@1', locale: app.getLocale(), isDebug: !app.isPackaged },
        props,
      },
    ]),
  }).catch(() => undefined)
}
