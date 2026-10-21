import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, CheckCircle2, Table2, XCircle } from 'lucide-react'
import type { DashboardData } from '@shared/api'
import type { Defect, Session, Severity } from '@shared/types'
import { Gate } from '@/components/Gate'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, SectionTitle } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { cn, relativeTime } from '@/lib/utils'

const SEVERITIES: Severity[] = ['blocker', 'critical', 'major', 'minor', 'trivial']

interface Row {
  id: string
  title: string
  when: number
  passed: number
  failed: number
}

/**
 * Passed vs failed steps per session. Failures use the reserved status red; passes are a
 * recessive neutral so the pair stays distinguishable under colour-vision deficiency
 * (validated: deutan ΔE 13.6 light / 14.3 dark). Identity also comes from the legend icons.
 */
function StackedColumns({ rows, onOpen }: { rows: Row[]; onOpen(id: string): void }) {
  const [hover, setHover] = useState<number | null>(null)
  const H = 200
  const max = Math.max(4, ...rows.map((r) => r.passed + r.failed))
  const step = max <= 10 ? 2 : max <= 50 ? 10 : Math.ceil(max / 5 / 10) * 10
  const top = Math.ceil(max / step) * step
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step)
  const slot = 100 / rows.length
  const y = (v: number) => (v / top) * H

  return (
    <div className="relative">
      <div className="flex">
        <div className="relative mr-2 w-8 shrink-0" style={{ height: H }} aria-hidden="true">
          {ticks.map((tk) => (
            <span key={tk} className="absolute right-0 -translate-y-1/2 text-[11px] text-subtle tabular-nums" style={{ top: H - y(tk) }}>
              {tk}
            </span>
          ))}
        </div>
        <div className="relative flex-1" style={{ height: H }}>
          {ticks.map((tk) => (
            <div key={tk} className="absolute inset-x-0 h-px bg-line" style={{ top: H - y(tk) }} />
          ))}
          <div className="absolute inset-0 flex items-end">
            {rows.map((r, i) => {
              const pass = y(r.passed)
              const fail = y(r.failed)
              return (
                <button
                  key={r.id}
                  className="relative flex h-full items-end justify-center outline-none focus-visible:bg-hover"
                  style={{ width: `${slot}%` }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => onOpen(r.id)}
                  aria-label={`${r.title}: ${r.passed} passed, ${r.failed} failed`}
                >
                  {hover === i && <div className="absolute inset-y-0 inset-x-[10%] rounded-sm bg-hover" />}
                  <div className="relative flex w-full max-w-6 flex-col items-stretch">
                    {r.failed > 0 && <div className="rounded-t-[4px] bg-fail" style={{ height: Math.max(2, fail - (r.passed ? 2 : 0)), marginBottom: r.passed ? 2 : 0 }} />}
                    {r.passed > 0 && <div className={cn('bg-[var(--chart-neutral)]', r.failed ? '' : 'rounded-t-[4px]')} style={{ height: Math.max(2, pass) }} />}
                  </div>
                </button>
              )
            })}
          </div>
          {hover !== null && rows[hover] && (
            <div
              className="pointer-events-none absolute z-10 w-52 -translate-x-1/2 rounded-md border border-line bg-elev px-3 py-2 text-[12px] shadow-lg"
              style={{ left: `${(hover + 0.5) * slot}%`, bottom: H - y(rows[hover].passed + rows[hover].failed) + 10 }}
            >
              <div className="truncate font-medium">{rows[hover].title}</div>
              <div className="mb-1.5 text-[11px] text-subtle">{relativeTime(rows[hover].when)}</div>
              <div className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-[2px] bg-fail" /> Failed <span className="ml-auto text-fg tabular-nums">{rows[hover].failed}</span>
              </div>
              <div className="flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-[2px] bg-[var(--chart-neutral)]" /> Passed <span className="ml-auto text-fg tabular-nums">{rows[hover].passed}</span>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="mt-2 ml-10 flex justify-between text-[11px] text-subtle" aria-hidden="true">
        <span>Oldest</span>
        <span>Latest</span>
      </div>
    </div>
  )
}

/** Single-series horizontal bars: one hue, value at the tip, no legend needed. */
function SeverityBars({ counts }: { counts: Record<Severity, number> }) {
  const max = Math.max(1, ...Object.values(counts))
  return (
    <div className="flex flex-col gap-2.5">
      {SEVERITIES.map((s) => (
        <div key={s} className="flex items-center gap-3">
          <span className="w-16 text-[12px] text-muted capitalize">{s}</span>
          <div className="flex flex-1 items-center gap-2">
            <div className="h-4 rounded-r-[4px] bg-accent transition-[width] duration-300" style={{ width: `${(counts[s] / max) * 85}%`, minWidth: counts[s] ? 4 : 0 }} />
            <span className="text-[12px] text-fg tabular-nums">{counts[s]}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export function ReportsScreen() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [defects, setDefects] = useState<Defect[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [table, setTable] = useState(false)

  useEffect(() => {
    void Promise.all([api.sessions.list(), api.sessions.defects()]).then(async ([list, ds]) => {
      setSessions(list)
      setDefects(ds)
      const recent = list.filter((s) => s.status === 'ended').slice(0, 20).reverse()
      const bundles = await Promise.all(recent.map((s) => api.sessions.get(s.id)))
      setRows(
        bundles.filter(Boolean).map((b) => {
          const actionable = b!.steps.filter((s) => !['note', 'screenshot'].includes(s.action))
          const failed = actionable.filter((s) => s.status === 'failed').length
          return { id: b!.session.id, title: b!.session.title, when: b!.session.startedAt, passed: actionable.length - failed, failed }
        }),
      )
    })
  }, [])

  const severity = useMemo(() => {
    const c = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>
    for (const d of defects) c[d.severity]++
    return c
  }, [defects])

  const totals = rows.reduce((a, r) => ({ passed: a.passed + r.passed, failed: a.failed + r.failed }), { passed: 0, failed: 0 })
  const density = rows.length ? (defects.length / rows.length).toFixed(1) : '—'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={t('nav.reports')} subtitle="Last 20 sessions" help="reports" />
      <div className="min-h-0 flex-1 overflow-y-auto [--chart-neutral:#a3a3b2] [[data-theme=dark]_&]:[--chart-neutral:#5c5c6c] [[data-theme=high-contrast]_&]:[--chart-neutral:#bdbdbd]">
        {sessions && rows.length === 0 ? (
          <EmptyState icon={<BarChart3 />} title="No finished sessions yet" body="Pass and fail trends, defect density and severity appear here once you've recorded a few sessions." />
        ) : (
          <div className="mx-auto max-w-5xl px-8 py-6">
            <div className="mb-6 grid grid-cols-3 gap-3">
              <Card className="px-4 py-3.5">
                <div className="text-[12px] text-muted">Step pass rate</div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums">{totals.passed + totals.failed ? `${Math.round((totals.passed / (totals.passed + totals.failed)) * 100)}%` : '—'}</div>
              </Card>
              <Card className="px-4 py-3.5">
                <div className="text-[12px] text-muted">Defect density</div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums">{density}</div>
                <div className="text-[11.5px] text-subtle">defects per session</div>
              </Card>
              <Card className="px-4 py-3.5">
                <div className="text-[12px] text-muted">Failed steps</div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums">{totals.failed}</div>
                <div className="text-[11.5px] text-subtle">of {totals.passed + totals.failed}</div>
              </Card>
            </div>

            <SectionTitle
              action={
                <button onClick={() => setTable((v) => !v)} className="flex items-center gap-1.5 text-[12px] text-muted hover:text-fg" aria-pressed={table}>
                  {table ? <BarChart3 className="size-3.5" /> : <Table2 className="size-3.5" />} {table ? 'Show chart' : 'Show table'}
                </button>
              }
            >
              Steps per session
            </SectionTitle>
            <Card className="mb-6 p-5">
              <div className="mb-4 flex items-center gap-4 text-[12px] text-muted" aria-label="Legend">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[2px] bg-fail" />
                  <XCircle className="size-3.5" /> Failed
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[2px] bg-[var(--chart-neutral)]" />
                  <CheckCircle2 className="size-3.5" /> Passed
                </span>
              </div>
              {table ? (
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="text-left text-[11px] text-subtle uppercase">
                      <th className="py-1.5 font-medium">Session</th>
                      <th className="py-1.5 font-medium">When</th>
                      <th className="py-1.5 text-right font-medium">Passed</th>
                      <th className="py-1.5 text-right font-medium">Failed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows].reverse().map((r) => (
                      <tr key={r.id} className="cursor-pointer border-t border-line hover:bg-hover" onClick={() => navigate(`/session/${r.id}`)}>
                        <td className="py-1.5">{r.title}</td>
                        <td className="py-1.5 text-muted">{relativeTime(r.when)}</td>
                        <td className="py-1.5 text-right tabular-nums">{r.passed}</td>
                        <td className="py-1.5 text-right tabular-nums">{r.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <StackedColumns rows={rows} onOpen={(id) => navigate(`/session/${id}`)} />
              )}
            </Card>

            <SectionTitle>Defects by severity</SectionTitle>
            <Card className="mb-8 p-5">{defects.length ? <SeverityBars counts={severity} /> : <p className="text-[12.5px] text-muted">No defects recorded yet.</p>}</Card>

            <Gate feature="dashboards" inline title="Team dashboards" body="Coverage by Jira story, results per tester, and replay health across the team are part of Tracewise Team.">
              <Dashboards />
            </Gate>
          </div>
        )}
      </div>
    </div>
  )
}

function pct(a: number, b: number) {
  return b ? `${Math.round((a / b) * 100)}%` : '—'
}

/** Coverage per story, per-tester results and replay health (Team). */
function Dashboards() {
  const [d, setD] = useState<DashboardData | null>(null)
  useEffect(() => {
    api.sessions.dashboard().then(setD, () => setD(null))
  }, [])
  if (!d) return null
  const runPassed = d.runs.filter((r) => r.status === 'passed').length
  const th = 'py-1.5 text-left text-[11px] font-medium text-subtle uppercase'
  return (
    <>
      <SectionTitle>Coverage by story</SectionTitle>
      <Card className="mb-6 overflow-hidden">
        {d.stories.length === 0 ? (
          <p className="px-5 py-6 text-[12.5px] text-muted">Link sessions to Jira stories when you start them to see coverage here.</p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-5`}>Story</th>
                <th className={th}>Sessions</th>
                <th className={th}>Passing</th>
                <th className={th}>Defects</th>
                <th className={`${th} pr-5`}>Last tested</th>
              </tr>
            </thead>
            <tbody>
              {d.stories.map((s) => (
                <tr key={s.key} className="border-b border-line last:border-0">
                  <td className="py-2 pl-5">
                    <span className="font-mono text-[11.5px] text-accent">{s.key}</span> <span className="text-muted">{s.summary}</span>
                  </td>
                  <td className="tabular-nums">{s.sessions}</td>
                  <td>
                    <span className="flex items-center gap-1.5">
                      <span className={s.failed ? 'text-fail' : 'text-pass'}>●</span>
                      {pct(s.passed, s.sessions)}
                    </span>
                  </td>
                  <td className="tabular-nums">{s.defects}</td>
                  <td className="pr-5 text-muted">{new Date(s.lastAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <SectionTitle>By tester</SectionTitle>
      <Card className="mb-6 overflow-hidden">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line">
              <th className={`${th} pl-5`}>Tester</th>
              <th className={th}>Sessions</th>
              <th className={th}>Steps</th>
              <th className={th}>Failed steps</th>
              <th className={`${th} pr-5`}>Defects</th>
            </tr>
          </thead>
          <tbody>
            {d.testers.map((t) => (
              <tr key={t.name} className="border-b border-line last:border-0">
                <td className="py-2 pl-5">{t.name}</td>
                <td className="tabular-nums">{t.sessions}</td>
                <td className="tabular-nums">{t.steps}</td>
                <td className="tabular-nums">{t.failures}</td>
                <td className="pr-5 tabular-nums">{t.defects}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <SectionTitle>Replay health</SectionTitle>
      <Card className="p-5">
        {d.runs.length === 0 ? (
          <p className="text-[12.5px] text-muted">No replays yet.</p>
        ) : (
          <>
            <div className="mb-3 text-[13px]">
              <b className="text-[18px] tabular-nums">{pct(runPassed, d.runs.length)}</b> <span className="text-muted">of the last {d.runs.length} replays passed</span>
            </div>
            <div className="flex gap-[2px]" aria-label="Recent replay results, oldest first">
              {[...d.runs].reverse().map((r, i) => (
                <span
                  key={i}
                  title={`${new Date(r.at).toLocaleString()}: ${r.status}`}
                  className={`h-6 flex-1 rounded-[2px] ${r.status === 'passed' ? 'bg-[var(--chart-neutral)]' : r.status === 'flaky' ? 'bg-warn' : 'bg-fail'}`}
                />
              ))}
            </div>
            <div className="mt-2 flex gap-4 text-[11.5px] text-muted">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-[var(--chart-neutral)]" />Passed</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-warn" />Flaky</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-fail" />Failed</span>
            </div>
          </>
        )}
      </Card>
    </>
  )
}
