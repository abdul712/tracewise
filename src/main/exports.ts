import { randomUUID } from 'node:crypto'
import { unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { redactDeep } from '@shared/redact'
import { buildReportHtml } from '@shared/report'
import { buildTestCases } from '@shared/testcases'
import type { CaptureEvent, Defect, ID, Session, Step, TestCase } from '@shared/types'
import * as db from './db'
import { pro, ProOnlyError } from './pro'
import { readMedia } from './media'
import { getSettings } from './settings'

export interface ReportData {
  session: Session
  steps: Step[]
  events: CaptureEvent[]
  defects: Defect[]
  cases: TestCase[]
}

/** Session data for any export, with every string redacted. */
export function reportData(sessionId: ID, cases?: TestCase[]): ReportData {
  const session = db.sessions.get(sessionId)
  if (!session) throw new Error('Session not found.')
  const steps = db.steps.bySession(sessionId)
  const rules = getSettings().masking
  const secrets = steps.filter((s) => s.secret && s.value).map((s) => s.value!)
  const opts = { rules, secrets }
  return {
    session: redactDeep(session, opts),
    steps: redactDeep(steps, opts),
    events: redactDeep(db.events.bySession(sessionId), opts),
    defects: redactDeep(db.defects.bySession(sessionId), opts),
    cases: cases ?? buildTestCases(session, steps),
  }
}

function images(steps: Step[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of steps) {
    if (!s.screenshotId) continue
    const m = readMedia(s.screenshotId)
    if (m) out[s.screenshotId] = `data:${m.item.mime};base64,${m.data.toString('base64')}`
  }
  return out
}

export function reportHtml(d: ReportData, summary?: string): string {
  return buildReportHtml({ ...d, images: images(d.steps), summary, appVersion: app.getVersion(), generatedAt: Date.now(), branding: getSettings().templates.report })
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  const tmp = join(tmpdir(), `tracewise-report-${randomUUID()}.html`)
  writeFileSync(tmp, html)
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    await win.loadFile(tmp)
    return await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } })
  } finally {
    win.destroy()
    unlinkSync(tmp)
  }
}

/** A CSV cell. Cells starting with = + - @ (or a tab/CR) get a leading ' so spreadsheets do not run them as formulas. */
export const csvCell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`

export function stepsCsv(d: ReportData): string {
  return [
    ['#', 'Action', 'Description', 'Status', 'Flags', 'URL', 'Time'].join(','),
    ...d.steps.map((s) => [String(s.index + 1), s.action, s.description, s.status, s.flags.join('; '), s.url, new Date(s.timestamp).toISOString()].map(csvCell).join(',')),
  ].join('\n')
}

export type ExportFormat = 'html' | 'pdf' | 'docx' | 'xlsx' | 'csv'

export async function renderExport(sessionId: ID, format: ExportFormat, summary?: string): Promise<{ data: Buffer; mime: string; ext: string }> {
  const d = reportData(sessionId)
  switch (format) {
    case 'html':
      return { data: Buffer.from(reportHtml(d, summary)), mime: 'text/html', ext: 'html' }
    case 'pdf':
      return { data: await htmlToPdf(reportHtml(d, summary)), mime: 'application/pdf', ext: 'pdf' }
    case 'csv':
      return { data: Buffer.from(stepsCsv(d)), mime: 'text/csv', ext: 'csv' }
    default: {
      const render = pro.exportFormats?.[format]
      if (!render) throw new ProOnlyError('Word and Excel reports')
      return render(d, summary)
    }
  }
}
