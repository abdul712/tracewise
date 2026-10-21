import { writeFileSync } from 'node:fs'
import { dialog } from 'electron'
import { slugify } from '@shared/codegen'
import { redactText } from '@shared/redact'
import type { ID } from '@shared/types'
import { translateTexts } from './artifacts'
import { record } from './audit'
import * as db from './db'
import { bus } from './events'
import { htmlToPdf, renderExport, reportData, reportHtml, type ExportFormat } from './exports'
import { requireFeature } from './license'
import { getPolicy } from './policy'
import { readMedia } from './media'
import { getSettings } from './settings'

export function guardExport() {
  if (getPolicy()?.disableExport) throw new Error('Exports are turned off by your administrator.')
}

export const fileName = (title: string, ext: string) => `${slugify(title)}-report.${ext}`

export async function exportReport(sessionId: ID, format: ExportFormat, language?: string): Promise<string | null> {
  guardExport()
  if (!['html', 'pdf'].includes(format)) requireFeature('exportAll')
  const session = db.sessions.get(sessionId)
  if (!session) throw new Error('Session not found.')
  const out = language ? await translatedExport(sessionId, format, language) : await renderExport(sessionId, format)
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: fileName(session.title, out.ext), filters: [{ name: format.toUpperCase(), extensions: [out.ext] }] })
  if (canceled || !filePath) return null
  writeFileSync(filePath, out.data)
  record('report.export', filePath, `${format}${language ? ` (${language})` : ''}`)
  bus.emitEvent('export.created', { sessionId, format, path: filePath })
  return filePath
}

/** Render a report with its human text translated by AI. */
async function translatedExport(sessionId: ID, format: ExportFormat, language: string) {
  const d = reportData(sessionId)
  const texts = [
    d.session.summary ?? '',
    ...d.steps.map((s) => s.description),
    ...d.cases.flatMap((c) => [c.title, ...c.steps.flatMap((s) => [s.action, s.expected])]),
    ...d.defects.map((x) => x.title),
  ]
  const out = await translateTexts(texts, language, sessionId)
  let i = 0
  const next = () => out[i++]
  const summary = next() || undefined
  for (const s of d.steps) s.description = next()
  for (const c of d.cases) {
    c.title = next()
    for (const s of c.steps) {
      s.action = next()
      s.expected = next()
    }
  }
  for (const x of d.defects) x.title = next()
  if (format === 'html') return { data: Buffer.from(reportHtml(d, summary)), mime: 'text/html', ext: 'html' }
  if (format === 'pdf') return { data: await htmlToPdf(reportHtml(d, summary)), mime: 'application/pdf', ext: 'pdf' }
  return renderExport(sessionId, format, summary)
}

export async function exportMedia(sessionId: ID, kind: 'har' | 'trace' | 'video'): Promise<string | null> {
  guardExport()
  const session = db.sessions.get(sessionId)
  const id = kind === 'har' ? session?.harMediaId : kind === 'trace' ? session?.traceMediaId : session?.videoMediaId
  const m = id ? readMedia(id) : null
  if (!m) throw new Error(kind === 'har' ? 'This session has no HAR file. Turn on HAR capture in Settings → Capture.' : kind === 'trace' ? 'This session has no Playwright trace.' : 'This session has no video. Turn on video in Settings → Capture.')
  const ext = kind === 'har' ? 'har' : kind === 'trace' ? 'zip' : 'webm'
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: `${slugify(session!.title)}.${ext}` })
  if (canceled || !filePath) return null
  writeFileSync(filePath, kind === 'har' ? redactText(m.data.toString('utf8'), { rules: getSettings().masking, emails: false }) : m.data)
  record(`${kind}.export`, filePath)
  return filePath
}

/** Save any stored media (clip, audio, annotated image) to a file. */
export async function saveMedia(mediaId: ID): Promise<string | null> {
  guardExport()
  const m = readMedia(mediaId)
  if (!m) throw new Error('Media not found.')
  const ext = m.item.mime.split('/')[1]?.replace('jpeg', 'jpg').replace('x-', '') ?? 'bin'
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: `${m.item.kind}-${m.item.id.slice(0, 8)}.${ext}` })
  if (canceled || !filePath) return null
  writeFileSync(filePath, m.data)
  record('media.export', filePath, m.item.kind)
  return filePath
}
