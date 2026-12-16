import { esc, safeHref } from './report'
import type { CaptureEvent, DefectDraft, DefectTemplate, Session, Severity, Step } from './types'

/** Steps leading up to (and including) the failure, capped so prompts stay small. */
export function stepsUpTo(steps: Step[], failStep: Step | null, max = 25): Step[] {
  const end = failStep ? steps.findIndex((s) => s.id === failStep.id) + 1 : steps.length
  return steps.slice(Math.max(0, end - max), end || steps.length)
}

/** Failure events near a step (or the whole session when no step is given). */
export function eventsNear(events: CaptureEvent[], step: Step | null, windowMs = 15_000): CaptureEvent[] {
  const failures = events.filter((e) => e.isFailure || e.level === 'error')
  if (!step) return failures.slice(-20)
  return failures.filter((e) => e.stepId === step.id || Math.abs(e.timestamp - step.timestamp) <= windowMs).slice(-20)
}

export function environmentLine(session: Session): string {
  const parts = [
    session.environment && `Environment: ${session.environment}`,
    session.build && `Build: ${session.build}`,
    session.browser && `Browser: ${session.browser.channel} ${session.browser.version}`,
    session.browser && `OS: ${session.browser.os}`,
    session.browser?.viewport && `Viewport: ${session.browser.viewport.width}×${session.browser.viewport.height}`,
    `URL: ${session.startUrl}`,
  ]
  return parts.filter(Boolean).join(' · ')
}

function guessSeverity(events: CaptureEvent[]): Severity {
  if (events.some((e) => (e.data?.status ?? 0) >= 500 || e.kind === 'pageerror')) return 'critical'
  if (events.some((e) => (e.data?.status ?? 0) >= 400 || e.kind === 'toast')) return 'major'
  return 'minor'
}

/** A complete defect built without AI, used offline or when no model is configured. */
export function buildFallbackDefect(session: Session, steps: Step[], events: CaptureEvent[], failStep: Step | null): DefectDraft {
  const repro = stepsUpTo(steps, failStep).filter((s) => !['note', 'screenshot', 'fail'].includes(s.action))
  const near = eventsNear(events, failStep)
  const first = near[0]
  const symptom =
    failStep?.action === 'fail' && failStep.value
      ? failStep.value
      : first
        ? first.kind === 'network'
          ? `${first.data?.method ?? 'Request'} ${shortUrl(first.data?.url)} returns ${first.data?.status}`
          : first.text.split('\n')[0].slice(0, 80)
        : failStep
          ? `${failStep.description} fails`
          : 'Unexpected behaviour'
  return {
    title: symptom.slice(0, 120),
    summary: `While testing "${session.title}": ${symptom}${failStep ? `, right after the step: ${failStep.description}` : ''}.`,
    stepsToReproduce: repro.length ? repro.map((s) => s.description) : [`Open ${session.startUrl}`],
    expected: failStep?.assertion?.expected
      ? `${failStep.assertion.expected}`
      : 'The action completes without errors.',
    actual: near.length ? [...new Set(near.map((e) => e.text.split('\n')[0]))].slice(0, 5).join('\n') : symptom,
    severity: guessSeverity(near),
    environment: environmentLine(session),
  }
}

export function shortUrl(url?: string): string {
  if (!url) return ''
  try {
    const u = new URL(url)
    return u.pathname + (u.search ? '?…' : '')
  } catch {
    return url.slice(0, 80)
  }
}

/** Compact, model-friendly context for AI tasks. Values must already be redacted. */
export function sessionContext(session: Session, steps: Step[], events: CaptureEvent[]): string {
  const lines = [
    `Session: ${session.title} (${session.type})`,
    session.charter ? `Charter: ${session.charter}` : '',
    environmentLine(session),
    '',
    'Steps:',
    ...steps.map(
      (s) =>
        `${s.index + 1}. [${s.status}] ${s.description}${s.flags.length ? ` — flags: ${s.flags.join('; ')}` : ''} (url: ${s.url})`,
    ),
    '',
    'Failures and errors:',
    ...events
      .filter((e) => e.isFailure || e.level === 'error')
      .slice(-30)
      .map((e) => `- ${e.kind}: ${e.text.split('\n').slice(0, 3).join(' ').slice(0, 300)}`),
  ]
  return lines.filter((l) => l !== undefined).join('\n')
}

/** Format a defect as Markdown (GitHub, Linear, clipboard). */
export function defectToMarkdown(d: DefectDraft): string {
  return [
    d.summary,
    '',
    '## Steps to reproduce',
    ...d.stepsToReproduce.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Expected',
    d.expected,
    '',
    '## Actual',
    d.actual,
    '',
    `**Severity:** ${d.severity}`,
    `**Environment:** ${d.environment}`,
    d.rootCauseHint ? `\n**Possible cause:** ${d.rootCauseHint}` : '',
    d.observability?.length ? `\n## Backend traces\n${d.observability.map((o) => `- [${o.name}](${o.url})`).join('\n')}` : '',
    '',
    '_Filed with Tracewise._',
  ].join('\n')
}

/** HTML body for trackers that take HTML (Azure DevOps repro steps). */
export function defectToHtml(d: DefectDraft): string {
  return [
    `<p>${esc(d.summary)}</p>`,
    d.stepsToReproduce.length ? `<h3>Steps to reproduce</h3><ol>${d.stepsToReproduce.filter(Boolean).map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '',
    d.expected ? `<h3>Expected</h3><p>${esc(d.expected).replace(/\n/g, '<br/>')}</p>` : '',
    d.actual ? `<h3>Actual</h3><p>${esc(d.actual).replace(/\n/g, '<br/>')}</p>` : '',
    `<p><b>Severity:</b> ${esc(d.severity)}<br/><b>Environment:</b> ${esc(d.environment)}</p>`,
    d.rootCauseHint ? `<p><b>Possible cause:</b> ${esc(d.rootCauseHint)}</p>` : '',
    d.observability?.length ? `<h3>Backend traces</h3><ul>${d.observability.map((o) => `<li><a href="${safeHref(o.url)}">${esc(o.name)}</a></li>`).join('')}</ul>` : '',
    '<p><i>Filed with Tracewise</i></p>',
  ].join('')
}

/** Fill `{metadata.KEY}`, `{session.build}`, `{session.environment}` and `{severity}` placeholders. */
export function fillPlaceholders(text: string, session: Session, d: DefectDraft): string {
  return text.replace(/\{(metadata\.[\w.-]+|session\.\w+|severity|tester)\}/g, (_, key: string) => {
    if (key === 'severity') return d.severity
    if (key === 'tester') return session.tester ?? ''
    if (key.startsWith('metadata.')) return session.metadata?.[key.slice(9)] ?? ''
    const v = (session as unknown as Record<string, unknown>)[key.slice(8)]
    return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
  })
}

/** Apply a defect template: title prefix, enabled sections, labels, priority and custom fields. */
export function applyTemplate(d: DefectDraft, t: DefectTemplate | undefined, session: Session) {
  if (!t) return { draft: d, labels: [] as string[], priority: undefined as string | undefined, customFields: {} as Record<string, string> }
  const prefix = fillPlaceholders(t.titlePrefix, session, d)
  const draft: DefectDraft = {
    ...d,
    title: prefix && !d.title.startsWith(prefix) ? `${prefix} ${d.title}`.trim() : d.title,
    summary: t.sections.summary ? d.summary : '',
    stepsToReproduce: t.sections.steps ? d.stepsToReproduce : [],
    expected: t.sections.expected ? d.expected : '',
    actual: t.sections.actual ? d.actual : '',
    environment: t.sections.environment ? d.environment : '',
    rootCauseHint: t.sections.rootCause ? d.rootCauseHint : undefined,
    observability: t.sections.observability ? d.observability : undefined,
  }
  const customFields = Object.fromEntries(t.customFields.filter((f) => f.field).map((f) => [f.field, fillPlaceholders(f.value, session, d)]))
  return { draft, labels: t.labels, priority: t.priorityMap[d.severity], customFields }
}
