import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, KeyRound, Play, RotateCcw, Sparkles, Wand2, XCircle } from 'lucide-react'
import type { SessionBundle } from '@shared/api'
import { locatorToCode } from '@shared/locators'
import type { Run, RunStatus } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage, relativeTime } from '@/lib/utils'
import { Gate } from '../Gate'
import { Badge, Button, Card, Field, Input, Select, Spinner, Switch } from '../ui'

export const RUN_TONE: Record<RunStatus, 'pass' | 'fail' | 'warn' | 'neutral' | 'info'> = {
  passed: 'pass',
  failed: 'fail',
  flaky: 'warn',
  error: 'fail',
  running: 'info',
  queued: 'neutral',
}

/** Replay verification: re-run the recorded flow, flag flaky steps, accept healed locators. */
export function ReplayPanel({ bundle, live, onChanged }: { bundle: SessionBundle; live: boolean; onChanged(): void }) {
  const { settings } = useStore()
  const id = bundle.session.id
  const [runs, setRuns] = useState<Run[]>(bundle.runs)
  const [selected, setSelected] = useState<string | null>(bundle.runs[0]?.id ?? null)
  const [attempts, setAttempts] = useState(String(settings?.replay.attempts ?? 3))
  const [headless, setHeadless] = useState(settings?.replay.headless ?? true)
  const [running, setRunning] = useState(false)
  const [secrets, setSecrets] = useState<{ name: string; stored: boolean }[]>([])
  const [values, setValues] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const [r, s] = await Promise.all([api.runs.list(id), api.runs.secrets(id)])
    setRuns(r)
    setSecrets(s)
    setSelected((cur) => cur ?? r[0]?.id ?? null)
  }, [id])

  useEffect(() => {
    void load()
    return api.on('runs:progress', (p) => {
      const run = p as Run
      if (run.sessionId !== id) return
      setRuns((list) => [run, ...list.filter((r) => r.id !== run.id)])
      setSelected(run.id)
    })
  }, [id, load])

  async function start() {
    for (const [name, value] of Object.entries(values)) if (value) await api.runs.setSecret(name, value)
    setValues({})
    setRunning(true)
    try {
      const run = await api.runs.replay(id, { attempts: Number(attempts), headless })
      setSelected(run.id)
      if (run.status === 'passed') toast.success('Replay passed')
      else if (run.status === 'flaky') toast.warning(`Replay was flaky: ${run.flakySteps.length} unstable step(s)`)
      else toast.error(`Replay ${run.status}`, { description: run.error })
      await load()
      onChanged()
    } catch (err) {
      toast.error('Replay could not run', { description: errorMessage(err) })
    } finally {
      setRunning(false)
    }
  }

  const run = runs.find((r) => r.id === selected) ?? null
  const missing = secrets.filter((s) => !s.stored && !values[s.name])
  const stepIndex = new Map(bundle.steps.map((s) => [s.id, s]))

  return (
    <Gate feature="replay" title="Replay verification is in Pro" body="Pro replays the recorded flow to prove the generated test passes, and flags steps that pass only some of the time.">
      <div className="grid h-full min-h-0 grid-cols-[300px_1fr]">
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto border-r border-line p-4">
          <Card className="flex flex-col gap-3 p-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Attempts" htmlFor="rp-attempts">
                <Select id="rp-attempts" value={attempts} onChange={(e) => setAttempts(e.target.value)}>
                  {[1, 2, 3, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Show browser" htmlFor="rp-headed">
                <div className="flex h-8 items-center">
                  <Switch id="rp-headed" checked={!headless} label="Show browser" onCheckedChange={(v) => setHeadless(!v)} />
                </div>
              </Field>
            </div>
            {secrets.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <KeyRound className="size-3.5" /> Secrets for password fields
                </div>
                {secrets.map((s) => (
                  <Input
                    key={s.name}
                    type="password"
                    aria-label={s.name}
                    placeholder={s.stored ? `${s.name} (stored in keychain)` : s.name}
                    value={values[s.name] ?? ''}
                    onChange={(e) => setValues({ ...values, [s.name]: e.target.value })}
                    className="font-mono text-[12px]"
                  />
                ))}
              </div>
            )}
            <Button variant="primary" onClick={() => void start()} loading={running} disabled={live || missing.length > 0}>
              <Play className="fill-current" /> Replay {attempts}×
            </Button>
            {missing.length > 0 && <p className="text-[11.5px] text-warn">Enter {missing.map((m) => m.name).join(', ')} to replay.</p>}
          </Card>
          <div>
            <div className="mb-1.5 px-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">History</div>
            {runs.length === 0 && <p className="px-1 text-[12.5px] text-muted">No replays yet.</p>}
            {runs.map((r) => (
              <button key={r.id} onClick={() => setSelected(r.id)} className={cn('mb-1 flex w-full items-center gap-2 rounded-md px-2 py-2 text-left', selected === r.id ? 'bg-active' : 'hover:bg-hover')}>
                {r.status === 'running' ? <Spinner /> : r.status === 'passed' ? <CheckCircle2 className="size-4 text-pass" /> : <XCircle className={cn('size-4', r.status === 'flaky' ? 'text-warn' : 'text-fail')} />}
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium capitalize">
                    {r.kind === 'verify' ? 'Fix verification' : 'Replay'} · {r.status}
                  </div>
                  <div className="text-[11.5px] text-muted">
                    {relativeTime(r.startedAt)} · {r.attempts} attempt{r.attempts === 1 ? '' : 's'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto p-5">
          {!run ? (
            <div className="grid h-full place-items-center text-[13px] text-muted">Run a replay to verify the recorded flow still works.</div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Badge tone={RUN_TONE[run.status]} className="capitalize">
                  {run.status}
                </Badge>
                <span className="text-[12.5px] text-muted">
                  {run.endedAt ? `${((run.endedAt - run.startedAt) / 1000).toFixed(1)} s` : 'Running…'}
                  {run.flakySteps.length ? ` · ${run.flakySteps.length} flaky step${run.flakySteps.length === 1 ? '' : 's'}` : ''}
                </span>
              </div>
              {run.error && <p className="rounded-md bg-fail/10 px-3 py-2 text-[12.5px] text-fail">{run.error}</p>}

              {run.healed.length > 0 && (
                <Card className="p-4">
                  <div className="mb-2 flex items-center gap-2 text-[13px] font-medium">
                    <Wand2 className="size-4 text-accent" /> {run.healed.length} locator{run.healed.length === 1 ? '' : 's'} healed
                    <div className="flex-1" />
                    {run.healed.every((h) => h.accepted) ? (
                      <Badge tone="pass">Accepted</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          void api.runs.acceptHealing(run.id).then(() => {
                            toast.success('Healed locators saved to the steps')
                            void load()
                            onChanged()
                          })
                        }
                      >
                        <Sparkles /> Accept fixes
                      </Button>
                    )}
                  </div>
                  {run.healed.map((h) => (
                    <div key={h.stepId} className="border-t border-line py-2 text-[12px]">
                      <div className="mb-1">
                        Step {(stepIndex.get(h.stepId)?.index ?? 0) + 1}: {stepIndex.get(h.stepId)?.description}
                      </div>
                      <div className="font-mono text-[11px] text-fail line-through">{locatorToCode(h.from).replace(/^page\./, '')}</div>
                      <div className="font-mono text-[11px] text-pass">{locatorToCode(h.to).replace(/^page\./, '')}</div>
                    </div>
                  ))}
                </Card>
              )}

              {Array.from({ length: run.attempts }, (_, i) => i + 1).map((attempt) => {
                const rows = run.results.filter((r) => r.attempt === attempt)
                if (!rows.length) return null
                return (
                  <Card key={attempt} className="overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-[12.5px] font-medium">
                      Attempt {attempt}
                      {rows.some((r) => r.status === 'failed') ? <Badge tone="fail">Failed</Badge> : <Badge tone="pass">Passed</Badge>}
                    </div>
                    {rows.map((r, i) => (
                      <div key={i} className="flex items-start gap-3 border-b border-line px-4 py-2 last:border-0">
                        <span className="w-6 shrink-0 font-mono text-[11px] text-subtle">{r.index >= 0 ? r.index + 1 : '·'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[12.5px]">
                            {r.description}
                            {run.flakySteps.includes(r.stepId) && <Badge tone="warn">Flaky</Badge>}
                            {r.status === 'healed' && <Badge tone="accent">Healed</Badge>}
                          </div>
                          {r.error && <div className="mt-0.5 text-[11.5px] text-fail">{r.error}</div>}
                          {r.screenshotId && <img src={api.media.url(r.screenshotId)} alt="Failure screenshot" className="mt-2 max-w-sm rounded border border-line" />}
                        </div>
                        <span className={cn('text-[11px] font-medium capitalize', r.status === 'failed' ? 'text-fail' : r.status === 'skipped' ? 'text-subtle' : 'text-pass')}>{r.status}</span>
                        <span className="w-14 text-right text-[11px] text-subtle tabular-nums">{r.durationMs ? `${r.durationMs} ms` : ''}</span>
                      </div>
                    ))}
                  </Card>
                )
              })}
              <Button variant="ghost" size="sm" className="self-start" onClick={() => void start()} disabled={running || live}>
                <RotateCcw /> Run again
              </Button>
            </div>
          )}
        </div>
      </div>
    </Gate>
  )
}
