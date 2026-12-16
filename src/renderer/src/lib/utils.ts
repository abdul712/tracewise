import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

export function relativeTime(ts: number): string {
  const diff = Date.now() - ts
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  const mins = Math.round(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return rtf.format(-mins, 'minute')
  const hours = Math.round(mins / 60)
  if (hours < 24) return rtf.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 30) return rtf.format(-days, 'day')
  return new Date(ts).toLocaleDateString()
}

export function formatUsd(v: number): string {
  return v < 0.01 && v > 0 ? '<$0.01' : `$${v.toFixed(2)}`
}

export const isMac = navigator.userAgent.includes('Mac')

/** Render an Electron accelerator for display, e.g. CommandOrControl+Shift+N → ⌘⇧N. */
export function prettyAccel(accel: string): string[] {
  return accel.split('+').map((k) => {
    if (k === 'CommandOrControl' || k === 'CmdOrCtrl') return isMac ? '⌘' : 'Ctrl'
    if (k === 'Shift') return isMac ? '⇧' : 'Shift'
    if (k === 'Alt' || k === 'Option') return isMac ? '⌥' : 'Alt'
    if (k === 'Control' || k === 'Ctrl') return isMac ? '⌃' : 'Ctrl'
    return k
  })
}

export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // Strip Electron's IPC wrapper so users see the real message.
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
