import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, MEDIA_SCHEME, type EventChannel, type TracewiseApi } from '@shared/api'

const EVENTS: EventChannel[] = ['recorder:state', 'recorder:step', 'recorder:event', 'recorder:prompt', 'recorder:timebox', 'updates:status', 'settings:changed', 'license:changed', 'runs:progress', 'defects:changed', 'notice', 'nav', 'recorder:command', 'speech:progress', 'voice:realtime']

const api: Record<string, unknown> = {}
for (const [ns, methods] of Object.entries(API_METHODS)) {
  const group: Record<string, unknown> = {}
  for (const m of methods) group[m] = (...args: unknown[]) => ipcRenderer.invoke(`${ns}:${m}`, ...args)
  api[ns] = group
}
;(api.media as Record<string, unknown>).url = (id: string) => `${MEDIA_SCHEME}://${id}`
api.on = (channel: EventChannel, listener: (payload: unknown) => void) => {
  if (!EVENTS.includes(channel)) throw new Error(`Unknown channel ${channel}`)
  const wrapped = (_e: unknown, payload: unknown) => listener(payload)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}
api.expandBar = (expanded: boolean) => ipcRenderer.send('recorder:expand', expanded)
// Screen-mode capture window streams frames to the main process.
api.screenFrame = (data: ArrayBuffer, ts: number, width: number, height: number) => ipcRenderer.send('screen:frame', data, ts, width, height)

contextBridge.exposeInMainWorld('tracewise', api)
