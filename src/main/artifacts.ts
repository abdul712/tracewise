import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dialog } from 'electron'
import { generateScript } from '@shared/codegen'
import { applyTemplate, buildFallbackDefect, eventsNear, sessionContext, stepsUpTo } from '@shared/defect'
import { integration } from '@shared/integrations'
import { redactDeep, redactText } from '@shared/redact'
import { buildTestCases } from '@shared/testcases'
import type { Defect, DefectDraft, DuplicateCandidate, ID, ScriptFramework, Severity, TestCase, TrackerKind } from '@shared/types'
import { NoModelError, parseJsonReply } from './ai/gateway'
import { gateway } from './ai'
import { record } from './audit'
import * as db from './db'
import { bus } from './events'
import { pro } from './pro'
import { tracker } from './integrations/trackers'
import type { Attachment, FileFields } from './integrations/trackers/types'
import { can, requireFeature } from './license'
import { readMedia } from './media'
import { getSettings } from './settings'

const SEVERITIES: Severity[] = ['blocker', 'critical', 'major', 'minor', 'trivial']

export function load(sessionId: ID) {
  const session = db.sessions.get(sessionId)
  if (!session) throw new Error('Session not found.')
  return { session, steps: db.steps.bySession(sessionId), events: db.events.bySession(sessionId) }
}

function aiWarning(err: unknown): string {
  if (err instanceof NoModelError) return err.message
  return `AI was unavailable, so Tracewise used its built-in template. ${(err as Error).message}`
}

const secretsOf = (sessionId: ID) =>
  db.steps
    .bySession(sessionId)
    .filter((s) => s.secret && s.value)
    .map((s) => s.value!)

// ---------- Defects ----------

export async function draftDefect(sessionId: ID, stepId: ID | null) {
  const { session, steps, events } = load(sessionId)
  const failStep = (stepId && steps.find((s) => s.id === stepId)) || [...steps].reverse().find((s) => s.status === 'failed') || null
  const fallback = buildFallbackDefect(session, steps, events, failStep)
  const links = can('observability') && pro.observabilityLinks ? await pro.observabilityLinks(events, failStep?.timestamp ?? Date.now()).catch(() => []) : []
  if (links.length) fallback.observability = links
  if (!gateway.hasModel('defect')) return { draft: fallback, usedAi: false }

  const context = sessionContext(session, stepsUpTo(steps, failStep), eventsNear(events, failStep, 60_000))
  const content: Parameters<typeof gateway.run>[1] = [
    {
      type: 'text',
      text: `${context}\n\nThe failure to report is ${failStep ? `step ${failStep.index + 1}: "${failStep.description}"${failStep.flags.length ? ` (${failStep.flags.join('; ')})` : ''}` : 'the most significant failure above'}.\nEnvironment line to use: ${fallback.environment}`,
    },
  ]
  // Attach the failure screenshot when a vision-capable model handles defects.
  const shot = failStep?.screenshotId ? readMedia(failStep.screenshotId) : null
  if (shot) content.push({ type: 'image', mime: shot.item.mime, base64: shot.data.toString('base64') })

  try {
    const res = await gateway.run('defect', content, { sessionId, secrets: secretsOf(sessionId) })
    const parsed = parseJsonReply<Partial<DefectDraft>>(res.text)
    const draft: DefectDraft = {
      title: String(parsed.title || fallback.title).slice(0, 200),
      summary: String(parsed.summary || fallback.summary),
      stepsToReproduce: Array.isArray(parsed.stepsToReproduce) && parsed.stepsToReproduce.length ? parsed.stepsToReproduce.map(String) : fallback.stepsToReproduce,
      expected: String(parsed.expected || fallback.expected),
      actual: String(parsed.actual || fallback.actual),
      severity: SEVERITIES.includes(parsed.severity as Severity) ? (parsed.severity as Severity) : fallback.severity,
      environment: String(parsed.environment || fallback.environment),
      rootCauseHint: parsed.rootCauseHint ? String(parsed.rootCauseHint) : undefined,
      observability: links.length ? links : undefined,
    }
    return { draft, usedAi: true, warning: res.attempts.length ? `Used fallback model ${res.model}.` : undefined }
  } catch (err) {
    return { draft: fallback, usedAi: false, warning: aiWarning(err) }
  }
}

export function saveDefect(defect: Defect): Defect {
  const d = { ...defect, id: defect.id || randomUUID(), createdAt: defect.createdAt || Date.now() }
  db.defects.save(d)
  return d
}

function gateTracker(kind: TrackerKind) {
  if (integration(kind).edition !== 'community') requireFeature('extraTrackers')
}

/** Open issues in the tracker that probably describe the same problem. */
export async function findDuplicates(title: string, kind: TrackerKind, fields: FileFields): Promise<DuplicateCandidate[]> {
  requireFeature('duplicates')
  gateTracker(kind)
  const found = await tracker(kind).search(redactText(title, { rules: getSettings().masking }), fields)
  return found
    .filter((c) => c.score >= 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
}

function templateFor(sessionId: ID) {
  const s = getSettings()
  const session = db.sessions.get(sessionId)
  const project = session?.projectId ? db.projects.list().find((p) => p.id === session.projectId) : null
  const id = project?.templateId ?? s.templates.defaultDefect
  if (!id || !can('templates')) return undefined
  return s.templates.defects.find((t) => t.id === id)
}

export async function fileDefect(defectId: ID, kind: TrackerKind, fields: FileFields) {
  gateTracker(kind)
  const defect = db.defects.get(defectId)
  if (!defect) throw new Error('Save the defect before filing it.')
  const session = db.sessions.get(defect.sessionId)!
  const settings = getSettings()
  const safe = redactDeep(defect, { rules: settings.masking, secrets: secretsOf(defect.sessionId), emails: false })
  const t = applyTemplate(safe, templateFor(defect.sessionId), session)
  const attachments: Attachment[] = []
  defect.attachmentIds.forEach((id, i) => {
    const m = readMedia(id)
    if (!m) return
    const ext = m.item.mime === 'image/png' ? 'png' : m.item.mime === 'image/jpeg' ? 'jpg' : m.item.mime === 'video/webm' ? 'webm' : m.item.kind === 'har' ? 'har' : 'bin'
    let data = m.data
    if (m.item.kind === 'har') data = Buffer.from(redactText(m.data.toString('utf8'), { rules: settings.masking, emails: false }))
    attachments.push({ filename: `${m.item.kind}-${i + 1}.${ext}`, mime: m.item.mime, data })
  })
  const result = await tracker(kind).file(t.draft, attachments, {
    ...fields,
    labels: [...new Set([...(fields.labels ?? []), ...t.labels])],
    priority: fields.priority ?? t.priority,
    customFields: { ...t.customFields, ...(fields.customFields ?? {}) },
  })
  const saved: Defect = { ...defect, status: 'filed', tracker: kind, trackerKey: result.key, trackerUrl: result.url, trackerStatus: 'Open', trackerResolved: false, lastSyncedAt: Date.now() }
  db.defects.save(saved)
  record('defect.file', result.key, `${integration(kind).name}: ${result.url}`)
  bus.emitEvent('defect.filed', saved)
  return result
}

// ---------- Test cases and scripts ----------

export async function testCases(sessionId: ID, useAi: boolean): Promise<{ cases: TestCase[]; usedAi: boolean; warning?: string }> {
  const { session, steps, events } = load(sessionId)
  const cases = buildTestCases(session, steps)
  if (!useAi || !gateway.hasModel('testCases')) return { cases, usedAi: false }
  try {
    const res = await gateway.run('testCases', [{ type: 'text', text: sessionContext(session, steps, events) }], { sessionId, secrets: secretsOf(sessionId) })
    const parsed = parseJsonReply<{ cases?: TestCase[] }>(res.text)
    if (!parsed.cases?.length) throw new Error('No test cases in the reply.')
    return {
      cases: parsed.cases.map((c, i) => ({
        id: c.id || `TC-${String(i + 1).padStart(3, '0')}`,
        title: String(c.title ?? `Case ${i + 1}`),
        preconditions: Array.isArray(c.preconditions) ? c.preconditions.map(String) : [],
        steps: (c.steps ?? []).map((s) => ({ action: String(s.action ?? ''), data: s.data ? String(s.data) : undefined, expected: String(s.expected ?? '') })),
      })),
      usedAi: true,
    }
  } catch (err) {
    return { cases, usedAi: false, warning: aiWarning(err) }
  }
}

function scriptSettings(framework?: ScriptFramework) {
  const s = getSettings().script
  const fw = framework ?? s.framework
  if (fw !== 'playwright-ts' && fw !== 'playwright-js') requireFeature('frameworks')
  // Page objects (and the login setup that goes with them) are Pro.
  const pro = can('pageObjects')
  return { ...s, framework: fw, pageObjects: s.pageObjects && pro, dataDriven: s.dataDriven && pro, reuseLogin: s.reuseLogin && pro }
}

export async function script(sessionId: ID, useAi: boolean, framework?: ScriptFramework) {
  const { session, steps } = load(sessionId)
  const out = generateScript(session, steps, scriptSettings(framework))
  const base = { code: out.main.content, path: out.main.path, stepLines: out.stepLines, envVars: out.envVars, framework: out.framework, files: out.files.map((f) => f.path) }
  if (!useAi || !gateway.hasModel('script') || !out.framework.startsWith('playwright')) return { ...base, usedAi: false }
  try {
    const res = await gateway.run('script', [{ type: 'text', text: out.main.content }], { sessionId })
    const code = res.text.replace(/^\s*```(?:typescript|ts|javascript|js)?\s*\n/i, '').replace(/\n```\s*$/, '')
    if (!/test\(/.test(code)) throw new Error('The reply did not contain a Playwright test.')
    // AI output no longer lines up with recorded steps, so the step map is cleared.
    return { ...base, code, stepLines: {}, usedAi: true }
  } catch (err) {
    return { ...base, usedAi: false, warning: aiWarning(err) }
  }
}

export async function saveScript(sessionId: ID, code: string): Promise<string | null> {
  const session = db.sessions.get(sessionId)
  const fw = getSettings().script.framework
  const ext = { 'playwright-ts': 'spec.ts', 'playwright-js': 'spec.js', cypress: 'cy.js', 'selenium-java': 'java', 'selenium-python': 'py', 'selenium-csharp': 'cs' }[fw]
  const slug = (session?.title ?? 'session').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'session'
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath: `${slug}.${ext}` })
  if (canceled || !filePath) return null
  writeFileSync(filePath, code)
  record('script.save', filePath)
  return filePath
}

/** Write a complete, runnable test project (config, tests, page objects, data, CI) to a folder. */
export async function exportProject(sessionId: ID, framework?: ScriptFramework): Promise<string | null> {
  const { session, steps } = load(sessionId)
  const out = generateScript(session, steps, scriptSettings(framework))
  const { filePaths, canceled } = await dialog.showOpenDialog({ title: 'Choose a folder for the test project', properties: ['openDirectory', 'createDirectory'] })
  if (canceled || !filePaths[0]) return null
  const root = filePaths[0]
  for (const f of out.project) {
    const target = join(root, f.path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, f.content)
  }
  record('project.export', root, `${out.project.length} files, ${out.framework}`)
  bus.emitEvent('export.created', { sessionId, format: `project:${out.framework}`, path: root })
  return root
}

// ---------- AI extras ----------

export async function summarize(sessionId: ID): Promise<string> {
  const { session, steps, events } = load(sessionId)
  const res = await gateway.run('summary', [{ type: 'text', text: sessionContext(session, steps, events) }], { sessionId, secrets: secretsOf(sessionId) })
  const summary = res.text.trim()
  db.sessions.save({ ...session, summary })
  return summary
}

/** Rewrite raw step descriptions into readable ones (the "steps" task). */
export async function cleanSteps(sessionId: ID): Promise<number> {
  const { steps } = load(sessionId)
  const targets = steps.filter((s) => !['note', 'voice', 'screenshot'].includes(s.action))
  if (!targets.length) return 0
  const raw = targets.map((s, i) => `${i + 1}. ${s.action} | ${s.description} | element: ${JSON.stringify(s.element ?? {})} | url: ${s.url}`).join('\n')
  const res = await gateway.run('steps', [{ type: 'text', text: raw }], { sessionId, secrets: secretsOf(sessionId) })
  const parsed = parseJsonReply<{ steps?: string[] }>(res.text)
  if (!parsed.steps || parsed.steps.length !== targets.length) throw new Error('The model returned a different number of steps.')
  targets.forEach((s, i) => {
    const text = String(parsed.steps![i] ?? '').trim()
    if (text && !(s.secret && s.value && text.includes(s.value))) db.steps.save({ ...s, description: text })
  })
  return targets.length
}

/** Describe visible problems in a step's screenshot (the "vision" task). */
export async function analyzeScreenshot(stepId: ID): Promise<string> {
  const step = db.steps.get(stepId)
  const shot = step?.screenshotId ? readMedia(step.screenshotId) : null
  if (!step || !shot) throw new Error('This step has no screenshot.')
  const res = await gateway.run('vision', [{ type: 'image', mime: shot.item.mime, base64: shot.data.toString('base64') }, { type: 'text', text: `Step: ${step.description}` }], { sessionId: step.sessionId })
  const text = res.text.trim()
  if (!/no visible issues/i.test(text)) db.steps.save({ ...step, flags: [...new Set([...step.flags, `AI: ${text.slice(0, 160)}`])], status: step.status === 'passed' ? 'warning' : step.status })
  return text
}

/** Translate the human text of a report (steps, cases, defects, summary). */
export async function translateTexts(texts: string[], language: string, sessionId?: ID): Promise<string[]> {
  if (!texts.length) return texts
  const res = await gateway.run('translate', [{ type: 'text', text: `Target language: ${language}\nReturn JSON {"items": [...]} with exactly ${texts.length} strings, in order.\n${JSON.stringify(texts)}` }], { sessionId })
  const parsed = parseJsonReply<{ items?: string[] }>(res.text)
  if (!parsed.items || parsed.items.length !== texts.length) throw new Error('The translation did not return every item.')
  return parsed.items.map(String)
}

/** Keyword score of a session against a query, used to pick context for AI search and as the offline fallback. */
function scoreSession(q: string[], text: string): number {
  const t = text.toLowerCase()
  return q.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0)
}

/** Natural-language search across sessions, steps, events and defects. */
export async function searchSessions(question: string): Promise<{ answer: string; sessionIds: ID[]; usedAi: boolean }> {
  const words = question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  const all = db.sessions.list()
  const defects = db.defects.list()
  const scored = all
    .map((s) => {
      const steps = db.steps.bySession(s.id)
      const text = [s.title, s.charter, s.environment, s.build, s.storyKey, s.summary, ...steps.map((x) => `${x.description} ${x.flags.join(' ')} ${x.url}`), ...defects.filter((d) => d.sessionId === s.id).map((d) => d.title)].join(' ')
      return { s, steps, text, score: scoreSession(words, text) }
    })
    .sort((a, b) => b.score - a.score || b.s.startedAt - a.s.startedAt)
  const top = scored.filter((x) => x.score > 0).slice(0, 12)
  const pool = top.length ? top : scored.slice(0, 12)
  if (!gateway.hasModel('search')) {
    return { answer: top.length ? `${top.length} sessions mention ${words.join(', ')}.` : 'No sessions match.', sessionIds: top.map((x) => x.s.id), usedAi: false }
  }
  const context = pool
    .map((x, i) => `[${i + 1}] ${x.s.title} (${new Date(x.s.startedAt).toISOString().slice(0, 10)}, ${x.s.failureCount ?? 0} failures)\n${x.steps.slice(0, 25).map((st) => `  - [${st.status}] ${st.description}${st.flags.length ? ` (${st.flags[0]})` : ''}`).join('\n')}`)
    .join('\n\n')
  const res = await gateway.run('search', [{ type: 'text', text: `Question: ${question}\n\nSessions:\n${context}` }])
  const parsed = parseJsonReply<{ answer?: string; sessions?: number[] }>(res.text)
  return { answer: String(parsed.answer ?? res.text), sessionIds: (parsed.sessions ?? []).map((n) => pool[n - 1]?.s.id).filter(Boolean) as ID[], usedAi: true }
}
