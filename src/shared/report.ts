import type { CaptureEvent, Defect, ReportBranding, Session, Step, TestCase } from './types'

export interface ReportInput {
  session: Session
  steps: Step[]
  events: CaptureEvent[]
  defects: Defect[]
  cases: TestCase[]
  /** screenshot media id → data URI */
  images: Record<string, string>
  summary?: string
  appVersion: string
  generatedAt: number
  branding?: ReportBranding
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** A link target for generated HTML: only http(s) and mailto, escaped; anything else becomes "#". */
export function safeHref(url: unknown): string {
  const u = String(url ?? '').trim()
  return /^(https?:\/\/|mailto:)/i.test(u) ? esc(u) : '#'
}

function fmtDate(ts: number): string {
  return new Date(ts).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(s / 60)
  return m ? `${m}m ${s % 60}s` : `${s}s`
}

export function reportStats(steps: Step[]) {
  const actionable = steps.filter((s) => !['note', 'screenshot', 'voice'].includes(s.action))
  const failed = actionable.filter((s) => s.status === 'failed').length
  const warnings = actionable.filter((s) => s.status === 'warning').length
  const passed = actionable.length - failed - warnings
  const verdict: 'passed' | 'failed' = failed > 0 ? 'failed' : 'passed'
  return { total: actionable.length, passed, failed, warnings, verdict }
}

/** Self-contained HTML execution report (also the source for PDF export). */
export function buildReportHtml(input: ReportInput): string {
  const { session, steps, events, defects, cases, images } = input
  const b = input.branding
  const on = (k: keyof ReportBranding['sections']) => !b || b.sections[k]
  const quality = events.filter((e) => ['visual', 'a11y', 'perf'].includes(e.kind))
  const notes = steps.filter((s) => s.action === 'note' || s.action === 'voice')
  const noteCounts = ['problem', 'question', 'idea', 'praise'].map((t) => [t, notes.filter((n) => n.noteTag === t).length] as const).filter(([, n]) => n > 0)
  const stats = reportStats(steps)
  const failures = events.filter((e) => e.isFailure && !['visual', 'a11y', 'perf'].includes(e.kind))
  const duration = (session.endedAt ?? input.generatedAt) - session.startedAt

  const stepRows = steps
    .map((s) => {
      const img = on('screenshots') && s.screenshotId && images[s.screenshotId]
      const flags = s.flags.length ? `<div class="flags">${s.flags.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''
      return `<article class="step ${esc(s.status)}">
  <div class="idx">${s.index + 1}</div>
  <div class="body">
    <div class="row"><strong>${esc(s.description)}</strong><span class="badge ${esc(s.status)}">${esc(s.status)}</span></div>
    <div class="url">${esc(s.url)}</div>
    ${flags}
  </div>
  ${img ? `<img src="${img}" alt="Screenshot for step ${s.index + 1}" />` : ''}
</article>`
    })
    .join('\n')

  const caseHtml = cases
    .map(
      (c) => `<section class="case"><h3>${esc(c.id)} · ${esc(c.title)}</h3>
<p class="muted">Preconditions: ${esc(c.preconditions.join('; ') || 'None')}</p>
<table><thead><tr><th>#</th><th>Action</th><th>Data</th><th>Expected</th></tr></thead><tbody>
${c.steps.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.action)}</td><td>${esc(s.data ?? '')}</td><td>${esc(s.expected)}</td></tr>`).join('')}
</tbody></table></section>`,
    )
    .join('\n')

  const defectHtml = defects.length
    ? `<table><thead><tr><th>Title</th><th>Severity</th><th>Tracker</th></tr></thead><tbody>${defects
        .map(
          (d) =>
            `<tr><td>${esc(d.title)}</td><td><span class="sev ${esc(d.severity)}">${esc(d.severity)}</span></td><td>${
              d.trackerUrl ? `<a href="${safeHref(d.trackerUrl)}">${esc(d.trackerKey)}</a>` : 'Not filed'
            }</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p class="muted">No defects recorded.</p>'

  const failureHtml = failures.length
    ? `<table><thead><tr><th>Type</th><th>Detail</th></tr></thead><tbody>${failures
        .slice(0, 100)
        .map((e) => `<tr><td>${esc(e.kind)}</td><td class="mono">${esc(e.text.slice(0, 400))}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="muted">No console or network failures detected.</p>'

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(session.title)} · Execution report</title>
<style>
:root{--bg:#fff;--fg:#14141a;--muted:#6b6b7b;--line:#e7e7ee;--card:#fafafc;--pass:#16a34a;--fail:#dc2626;--warn:#d97706;--accent:${/^#[0-9a-f]{3,8}$/i.test(b?.accent ?? '') ? b!.accent : '#6d5efc'}}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:18px;color:var(--muted);font-size:13px}.brand img{height:28px}
@media (prefers-color-scheme:dark){:root{--bg:#0e0e12;--fg:#ededf2;--muted:#9a9aab;--line:#26262f;--card:#15151b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:48px 24px}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:1px solid var(--line);padding-bottom:24px}
h1{font-size:28px;margin:0 0 4px;letter-spacing:-.02em}h2{font-size:18px;margin:40px 0 12px}h3{font-size:15px;margin:20px 0 4px}
.muted{color:var(--muted)}.mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:12px;word-break:break-all}
.verdict{font-weight:600;padding:6px 14px;border-radius:999px;color:#fff;text-transform:uppercase;font-size:12px;letter-spacing:.06em}
.verdict.passed{background:var(--pass)}.verdict.failed{background:var(--fail)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:24px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px}.stat b{display:block;font-size:24px}
dl{display:grid;grid-template-columns:160px 1fr;gap:6px 16px;margin:0}dt{color:var(--muted)}
.step{display:grid;grid-template-columns:32px 1fr 220px;gap:16px;border:1px solid var(--line);border-left:4px solid var(--pass);border-radius:10px;padding:12px;margin-bottom:10px;break-inside:avoid;background:var(--card)}
.step.failed{border-left-color:var(--fail)}.step.warning{border-left-color:var(--warn)}.step.info{border-left-color:var(--muted)}
.step img{width:220px;border-radius:6px;border:1px solid var(--line)}.idx{font-weight:600;color:var(--muted)}
.row{display:flex;justify-content:space-between;gap:8px}.url{color:var(--muted);font-size:12px;word-break:break-all}
.badge{font-size:11px;text-transform:uppercase;letter-spacing:.05em;font-weight:600}.badge.passed{color:var(--pass)}.badge.failed{color:var(--fail)}.badge.warning{color:var(--warn)}.badge.info{color:var(--muted)}
.flags span{display:inline-block;font-size:11px;background:color-mix(in srgb,var(--fail) 12%,transparent);color:var(--fail);border-radius:6px;padding:1px 6px;margin:4px 4px 0 0}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:500}
.sev{font-weight:600;text-transform:capitalize}.sev.blocker,.sev.critical{color:var(--fail)}.sev.major{color:var(--warn)}
footer{margin-top:48px;color:var(--muted);font-size:12px;border-top:1px solid var(--line);padding-top:16px}
a{color:var(--accent)}
@media print{main{padding:0}.step{grid-template-columns:32px 1fr 180px}.step img{width:180px}}
</style></head>
<body><main>
${b?.logo || b?.companyName ? `<div class="brand">${b.logo ? `<img src="${/^(data:image\/|https?:\/\/)/i.test(b.logo) ? esc(b.logo) : ''}" alt="" />` : ''}<span>${esc(b.companyName)}</span></div>` : ''}
<header><div><div class="muted">Execution report</div><h1>${esc(session.title)}</h1>
<div class="muted">${esc(fmtDate(session.startedAt))} · ${esc(fmtDuration(duration))} · ${esc(session.type)} session</div></div>
<span class="verdict ${stats.verdict}">${stats.verdict}</span></header>
<div class="stats">
<div class="stat"><b>${stats.total}</b>Steps</div>
<div class="stat"><b style="color:var(--pass)">${stats.passed}</b>Passed</div>
<div class="stat"><b style="color:var(--fail)">${stats.failed}</b>Failed</div>
<div class="stat"><b>${defects.length}</b>Defects</div>
</div>
${on('summary') && (input.summary ?? session.summary) ? `<h2>Summary</h2><p>${esc(input.summary ?? session.summary)}</p>` : ''}
${on('environment') ? `<h2>Environment</h2>
<dl>
<dt>Start URL</dt><dd class="mono">${esc(session.startUrl)}</dd>
${session.environment ? `<dt>Environment</dt><dd>${esc(session.environment)}</dd>` : ''}
${session.build ? `<dt>Build</dt><dd>${esc(session.build)}</dd>` : ''}
${session.browser ? `<dt>Browser</dt><dd>${esc(session.browser.channel)} ${esc(session.browser.version)}</dd><dt>Operating system</dt><dd>${esc(session.browser.os)}</dd>` : ''}
${session.charter ? `<dt>Charter</dt><dd>${esc(session.charter)}</dd>` : ''}
${session.storyKey ? `<dt>Story</dt><dd>${session.storyUrl ? `<a href="${safeHref(session.storyUrl)}">${esc(session.storyKey)}</a>` : esc(session.storyKey)} ${esc(session.storySummary ?? '')}</dd>` : ''}
${session.tester ? `<dt>Tester</dt><dd>${esc(session.tester)}</dd>` : ''}
${Object.entries(session.metadata ?? {}).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}
</dl>` : ''}
${on('notes') && notes.length ? `<h2>Notes</h2>${noteCounts.length ? `<p class="muted">${noteCounts.map(([t, n]) => `${n} ${t}${n === 1 ? '' : 's'}`).join(' · ')}</p>` : ''}<ul>${notes.map((n) => `<li><b>${esc(n.noteTag ?? 'note')}</b>: ${esc(n.transcript ?? n.value ?? n.description)}</li>`).join('')}</ul>` : ''}
${on('steps') ? `<h2>Steps</h2>
${stepRows || '<p class="muted">No steps recorded.</p>'}` : ''}
${on('defects') ? `<h2>Defects</h2>
${defectHtml}` : ''}
${on('failures') ? `<h2>Console and network failures</h2>
${failureHtml}` : ''}
${on('failures') && quality.length ? `<h2>Visual, accessibility and performance checks</h2><table><thead><tr><th>Check</th><th>Finding</th></tr></thead><tbody>${quality
    .slice(0, 100)
    .map((e) => `<tr><td>${esc(e.kind === 'a11y' ? 'Accessibility' : e.kind === 'perf' ? 'Performance' : 'Visual')}</td><td>${esc(e.text)}</td></tr>`)
    .join('')}</tbody></table>` : ''}
${on('testCases') && cases.length ? `<h2>Test cases</h2>${caseHtml}` : ''}
<footer>${b?.footer ? `${esc(b.footer)}<br/>` : ''}Generated by Tracewise ${esc(input.appVersion)} on ${esc(fmtDate(input.generatedAt))}. Sensitive values were redacted.</footer>
</main></body></html>`
}
