import { generateScript, generateSuiteProject, slugify } from '@shared/codegen'
import { integration } from '@shared/integrations'
import { redactText } from '@shared/redact'
import { buildTestCases } from '@shared/testcases'
import type { DocsKind, ID, RepoKind, TestCase, TestMgmtKind } from '@shared/types'
import { load } from '@main/artifacts'
import { record } from '@main/audit'
import * as db from '@main/db'
import { bus } from '@main/events'
import { htmlToPdf, reportData, reportHtml } from '@main/exports'
import { readMedia } from '@main/media'
import { getSettings } from '@main/settings'
import { fileName, guardExport } from '@main/share'
import { publishDoc, type PublishInput } from './integrations/docs'
import { sendEmail } from './integrations/messaging'
import { openPullRequest } from './integrations/repos'
import { testManagement } from './integrations/testmgmt'

export async function emailReport(sessionId: ID, to?: string): Promise<void> {
  guardExport()
  const session = db.sessions.get(sessionId)!
  const d = reportData(sessionId)
  const html = reportHtml(d)
  const pdf = await htmlToPdf(html)
  const failed = d.steps.filter((s) => s.status === 'failed').length
  await sendEmail({
    to,
    subject: `Test report: ${session.title} (${failed ? `${failed} failed` : 'passed'})`,
    html: `<p>The execution report for <b>${session.title}</b> is attached.</p><p>${d.steps.length} steps, ${failed} failed, ${d.defects.length} defects.</p>${session.summary ? `<p>${session.summary}</p>` : ''}`,
    attachments: [{ filename: fileName(session.title, 'pdf'), content: pdf, contentType: 'application/pdf' }],
  })
  record('report.email', to ?? 'default recipients', session.title)
}

export async function publishReport(sessionId: ID, kind: DocsKind): Promise<string> {
  guardExport()
  const d = reportData(sessionId)
  const s = d.session
  const input: PublishInput = {
    title: `${s.title} · ${new Date(s.startedAt).toLocaleDateString()}`,
    sections: [
      ...(s.summary ? [{ heading: 'Summary', paragraphs: [s.summary] }] : []),
      { heading: 'Environment', paragraphs: [[s.environment && `Environment: ${s.environment}`, s.build && `Build: ${s.build}`, s.browser && `Browser: ${s.browser.channel} ${s.browser.version}`, `URL: ${s.startUrl}`].filter(Boolean).join(' · ')] },
      { heading: 'Steps', table: { head: ['#', 'Step', 'Status'], rows: d.steps.map((x) => [String(x.index + 1), x.description, x.status]) } },
      ...(d.defects.length ? [{ heading: 'Defects', table: { head: ['Title', 'Severity', 'Tracker'], rows: d.defects.map((x) => [x.title, x.severity, x.trackerKey ?? 'Not filed']) } }] : []),
      ...d.cases.map((c) => ({ heading: `${c.id} ${c.title}`, table: { head: ['#', 'Action', 'Expected'], rows: c.steps.map((x, i) => [String(i + 1), x.action, x.expected]) } })),
    ],
    images: d.steps
      .filter((x) => x.screenshotId && (x.status !== 'passed' || x.action === 'assert'))
      .slice(0, 20)
      .map((x) => ({ filename: `step-${x.index + 1}.jpg`, data: readMedia(x.screenshotId!)?.data ?? Buffer.alloc(0), caption: `Step ${x.index + 1}: ${x.description}` }))
      .filter((x) => x.data.length),
    pdf: kind === 'sharepoint' ? await htmlToPdf(reportHtml(d)) : undefined,
  }
  const url = await publishDoc(kind, input)
  record('report.publish', url, integration(kind).name)
  bus.emitEvent('export.created', { sessionId, format: kind, target: url })
  return url
}

/**
 * Push this session's test cases and their pass/fail results to a test-management tool.
 * `cases` are the cases shown in the Test cases tab (possibly AI-rewritten); without them
 * the built-in end-to-end case is used. A case fails when any of its recorded steps failed.
 */
export async function pushTestManagement(sessionId: ID, kind: TestMgmtKind, projectKey: string, folder?: string, planKey?: string, given?: TestCase[]) {
  const { session, steps } = load(sessionId)
  const failed = new Set(steps.filter((s) => s.status === 'failed').map((s) => s.id))
  const anyFailed = failed.size > 0
  const source = given?.length ? given : buildTestCases(session, steps)
  const cases = source.map((c) => ({
    ...c,
    status: (c.stepIds ? c.stepIds.some((id) => failed.has(id)) : anyFailed) ? ('failed' as const) : ('passed' as const),
  }))
  const opts = { rules: getSettings().masking, secrets: steps.filter((s) => s.secret && s.value).map((s) => s.value!) }
  const red = (v: string) => redactText(String(v ?? ''), opts)
  const safeCases = cases.map((c) => ({
    ...c,
    id: red(c.id),
    title: red(c.title),
    preconditions: (c.preconditions ?? []).map(red),
    steps: (c.steps ?? []).map((s) => ({ action: red(s.action), data: s.data ? red(s.data) : undefined, expected: red(s.expected) })),
  }))
  const res = await testManagement(kind).push({ session, cases: safeCases, projectKey, folder, planKey, runName: `${session.title} · ${new Date(session.startedAt).toLocaleString()}` })
  record('testmgmt.push', res.url ?? res.summary, integration(kind).name)
  return res
}

/** Open a pull request that adds generated tests (one or many sessions) to a repository. */
export async function pullRequest(sessionIds: ID[], kind: RepoKind, repo: string, baseBranch?: string, path?: string) {
  const settings = getSettings().script
  const items = sessionIds.map((id) => {
    const { session, steps } = load(id)
    return { session, steps }
  })
  const files =
    items.length === 1
      ? generateScript(items[0].session, items[0].steps, { ...settings, pageObjects: settings.pageObjects }).project
      : generateSuiteProject(items, settings)
  const prefix = (path ?? '').replace(/^\/|\/$/g, '')
  const title = items.length === 1 ? `Add UI test: ${items[0].session.title}` : `Add ${items.length} UI tests from Tracewise`
  const res = await openPullRequest(kind, {
    repo,
    baseBranch,
    branch: `tracewise/${slugify(items[0].session.title)}-${Date.now().toString(36)}`,
    title,
    body: [
      'Generated by [Tracewise](https://github.com/abdul712/tracewise) from recorded manual test sessions.',
      '',
      ...items.map((i) => `- **${i.session.title}** (${i.steps.length} steps, recorded ${new Date(i.session.startedAt).toLocaleDateString()})`),
      '',
      'Review locators and add secrets (see `.env.example`) as CI variables before merging.',
    ].join('\n'),
    files: files.map((f) => ({ path: prefix ? `${prefix}/${f.path}` : f.path, content: f.content })),
  })
  record('pullrequest.open', res.url, integration(kind).name)
  return res
}
