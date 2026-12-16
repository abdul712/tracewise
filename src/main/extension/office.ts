import { AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import ExcelJS from 'exceljs'
import { reportStats } from '@shared/report'
import { buildTestCases } from '@shared/testcases'
import { environmentLine } from '@shared/defect'
import type { ReportData } from '@main/exports'
import { readMedia } from '@main/media'
import { jpegSize } from '@main/recorder/jpeg'
import { getSettings } from '@main/settings'

/** Word and Excel execution reports. */

// ---------- Word ----------

const cell = (text: string, header = false) =>
  new TableCell({
    children: [new Paragraph({ children: [new TextRun({ text, bold: header, size: 18 })] })],
    shading: header ? { type: ShadingType.CLEAR, fill: 'F1F1F5', color: 'auto' } : undefined,
  })

function table(head: string[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E2EA' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E2EA' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E2EA' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [new TableRow({ tableHeader: true, children: head.map((h) => cell(h, true)) }), ...rows.map((r) => new TableRow({ children: r.map((c) => cell(c)) }))],
  })
}

export async function reportDocx(d: ReportData, summary?: string): Promise<Buffer> {
  const b = getSettings().templates.report
  const stats = reportStats(d.steps)
  const children: (Paragraph | Table)[] = []
  if (b.logo?.startsWith('data:image/')) {
    const data = Buffer.from(b.logo.split(',')[1], 'base64')
    children.push(new Paragraph({ children: [new ImageRun({ data, type: b.logo.includes('png') ? 'png' : 'jpg', transformation: { width: 120, height: 36 } })] }))
  }
  if (b.companyName) children.push(new Paragraph({ children: [new TextRun({ text: b.companyName, color: '6B6B7B' })] }))
  children.push(new Paragraph({ text: d.session.title, heading: HeadingLevel.TITLE }))
  children.push(
    new Paragraph({
      children: [
        new TextRun({ text: `Execution report · ${new Date(d.session.startedAt).toLocaleString()} · `, color: '6B6B7B' }),
        new TextRun({ text: stats.verdict.toUpperCase(), bold: true, color: stats.verdict === 'passed' ? '16A34A' : 'DC2626' }),
      ],
    }),
  )
  children.push(new Paragraph({ text: `${stats.total} steps · ${stats.passed} passed · ${stats.failed} failed · ${d.defects.length} defects` }))
  if (summary ?? d.session.summary) {
    children.push(new Paragraph({ text: 'Summary', heading: HeadingLevel.HEADING_1 }))
    children.push(new Paragraph({ text: summary ?? d.session.summary }))
  }
  children.push(new Paragraph({ text: 'Environment', heading: HeadingLevel.HEADING_1 }))
  children.push(new Paragraph({ text: environmentLine(d.session) }))
  children.push(new Paragraph({ text: 'Steps', heading: HeadingLevel.HEADING_1 }))
  children.push(table(['#', 'Step', 'Status', 'Notes'], d.steps.map((s) => [String(s.index + 1), s.description, s.status, s.flags.join('; ')])))
  if (b.sections.screenshots) {
    children.push(new Paragraph({ text: 'Screenshots', heading: HeadingLevel.HEADING_1 }))
    for (const s of d.steps) {
      if (!s.screenshotId) continue
      const m = readMedia(s.screenshotId)
      if (!m || m.item.mime !== 'image/jpeg') continue
      const size = jpegSize(m.data) ?? { width: 1280, height: 800 }
      const w = 560
      children.push(new Paragraph({ children: [new TextRun({ text: `Step ${s.index + 1}: ${s.description}`, bold: true })] }))
      children.push(new Paragraph({ alignment: AlignmentType.LEFT, children: [new ImageRun({ data: m.data, type: 'jpg', transformation: { width: w, height: Math.round((w / size.width) * size.height) } })] }))
    }
  }
  if (d.defects.length) {
    children.push(new Paragraph({ text: 'Defects', heading: HeadingLevel.HEADING_1 }))
    children.push(table(['Title', 'Severity', 'Tracker'], d.defects.map((x) => [x.title, x.severity, x.trackerKey ?? 'Not filed'])))
  }
  if (d.cases.length) {
    children.push(new Paragraph({ text: 'Test cases', heading: HeadingLevel.HEADING_1 }))
    for (const c of d.cases) {
      children.push(new Paragraph({ text: `${c.id} · ${c.title}`, heading: HeadingLevel.HEADING_2 }))
      children.push(table(['#', 'Action', 'Data', 'Expected'], c.steps.map((s, i) => [String(i + 1), s.action, s.data ?? '', s.expected])))
    }
  }
  if (b.footer) children.push(new Paragraph({ children: [new TextRun({ text: b.footer, color: '6B6B7B', size: 16 })] }))
  const doc = new Document({ creator: 'Tracewise', title: d.session.title, styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } }, sections: [{ children }] })
  return Buffer.from(await Packer.toBuffer(doc))
}

// ---------- Excel and CSV ----------

export async function reportXlsx(d: ReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Tracewise'
  const header = (ws: ExcelJS.Worksheet) => {
    ws.getRow(1).font = { bold: true }
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F1F5' } }
    ws.views = [{ state: 'frozen', ySplit: 1 }]
  }
  const steps = wb.addWorksheet('Steps')
  steps.columns = [
    { header: '#', key: 'n', width: 6 },
    { header: 'Action', key: 'action', width: 12 },
    { header: 'Description', key: 'description', width: 60 },
    { header: 'Status', key: 'status', width: 10 },
    { header: 'Flags', key: 'flags', width: 50 },
    { header: 'URL', key: 'url', width: 50 },
    { header: 'Time', key: 'time', width: 22 },
  ]
  for (const s of d.steps) steps.addRow({ n: s.index + 1, action: s.action, description: s.description, status: s.status, flags: s.flags.join('; '), url: s.url, time: new Date(s.timestamp).toISOString() })
  header(steps)
  const cases = wb.addWorksheet('Test cases')
  cases.columns = [
    { header: 'ID', key: 'id', width: 10 },
    { header: 'Title', key: 'title', width: 40 },
    { header: 'Step', key: 'n', width: 6 },
    { header: 'Action', key: 'action', width: 50 },
    { header: 'Data', key: 'data', width: 24 },
    { header: 'Expected', key: 'expected', width: 50 },
  ]
  for (const c of d.cases) c.steps.forEach((s, i) => cases.addRow({ id: c.id, title: c.title, n: i + 1, action: s.action, data: s.data ?? '', expected: s.expected }))
  header(cases)
  const defects = wb.addWorksheet('Defects')
  defects.columns = [
    { header: 'Title', key: 'title', width: 60 },
    { header: 'Severity', key: 'severity', width: 12 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Tracker key', key: 'key', width: 16 },
    { header: 'Link', key: 'url', width: 50 },
  ]
  for (const x of d.defects) defects.addRow({ title: x.title, severity: x.severity, status: x.trackerStatus ?? x.status, key: x.trackerKey ?? '', url: x.trackerUrl ?? '' })
  header(defects)
  const events = wb.addWorksheet('Console & network')
  events.columns = [
    { header: 'Time', key: 'time', width: 22 },
    { header: 'Kind', key: 'kind', width: 14 },
    { header: 'Level', key: 'level', width: 10 },
    { header: 'Detail', key: 'text', width: 100 },
  ]
  for (const e of d.events) events.addRow({ time: new Date(e.timestamp).toISOString(), kind: e.kind, level: e.level, text: e.text.slice(0, 2000) })
  header(events)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

