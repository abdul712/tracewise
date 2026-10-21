import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { GitPullRequest, Layers, Play, Plus, Trash2, X } from 'lucide-react'
import type { Project, Run, Session, Suite } from '@shared/types'
import { Gate } from '@/components/Gate'
import { PageHeader } from '@/components/PageHeader'
import { RUN_TONE } from '@/components/session/ReplayPanel'
import { PullRequestDialog } from '@/components/session/PullRequestDialog'
import { Badge, Button, Card, Dialog, EmptyState, Field, Input, Select, Spinner, Switch } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { cn, errorMessage, relativeTime } from '@/lib/utils'

/** Regression suites that grow from passed sessions and replay together. */
export function SuitesScreen() {
  const navigate = useNavigate()
  const [suites, setSuites] = useState<Suite[] | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [running, setRunning] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pr, setPr] = useState(false)

  const load = useCallback(async () => {
    const [s, ss, ps] = await Promise.all([api.suites.list(), api.sessions.list(), api.projects.list()])
    setSuites(s)
    setSessions(ss)
    setProjects(ps)
    setSelected((cur) => cur ?? s[0]?.id ?? null)
  }, [])

  useEffect(() => {
    void load()
    return api.on('runs:progress', (r) => {
      const run = r as Run
      if (run.kind === 'suite') void load()
    })
  }, [load])

  useEffect(() => {
    if (!selected) return setRuns([])
    void api.runs.list().then((all) => setRuns(all.filter((r) => r.suiteId === selected && r.kind === 'suite')))
  }, [selected, suites])

  const suite = suites?.find((s) => s.id === selected) ?? null
  const byId = new Map(sessions.map((s) => [s.id, s]))

  async function run(id: string) {
    setRunning(id)
    try {
      const r = await api.suites.run(id)
      r.status === 'passed' ? toast.success('Suite passed') : toast.error(`Suite ${r.status}`)
      await load()
    } catch (err) {
      toast.error('Suite could not run', { description: errorMessage(err) })
    } finally {
      setRunning(null)
    }
  }

  const save = (s: Suite) => api.suites.save(s).then(load)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        help="suites"
        title={t('nav.suites')}
        subtitle="Regression suites replay recorded sessions together"
        actions={
          <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
            <Plus /> New suite
          </Button>
        }
      />
      <Gate feature="suites" title="Regression suites are in Pro" body="Group passed sessions into a suite that grows on its own, replay it in one click or from CI, and open one pull request with every test.">
        {suites && suites.length === 0 ? (
          <EmptyState
            icon={<Layers />}
            title="No suites yet"
            body="Create a suite and turn on auto-add: every session that ends with no failures joins it. Run the suite before a release, or from CI with the Tracewise CLI."
            action={
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus /> New suite
              </Button>
            }
          />
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
            <div className="min-h-0 overflow-y-auto border-r border-line p-2">
              {suites?.map((s) => (
                <button key={s.id} onClick={() => setSelected(s.id)} className={cn('mb-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left', selected === s.id ? 'bg-active' : 'hover:bg-hover')}>
                  <Layers className="size-4 text-muted" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{s.name}</div>
                    <div className="text-[11.5px] text-muted">
                      {s.sessionIds.length} sessions{s.autoAdd ? ' · auto-add' : ''}
                    </div>
                  </div>
                  {s.lastRun && (
                    <Badge tone={RUN_TONE[s.lastRun.status]} className="capitalize">
                      {s.lastRun.status}
                    </Badge>
                  )}
                </button>
              ))}
            </div>
            <div className="min-h-0 overflow-y-auto">
              {!suite ? (
                <div className="grid h-40 place-items-center">{suites ? null : <Spinner />}</div>
              ) : (
                <div className="mx-auto max-w-4xl px-8 py-6">
                  <div className="mb-5 flex items-center gap-3">
                    <h2 className="flex-1 text-[18px] font-semibold tracking-tight">{suite.name}</h2>
                    <label className="flex items-center gap-2 text-[12.5px] text-muted">
                      <Switch checked={suite.autoAdd} label="Auto-add passed sessions" onCheckedChange={(autoAdd) => void save({ ...suite, autoAdd })} /> Auto-add passed sessions
                    </label>
                    <Button size="sm" onClick={() => setPr(true)} disabled={!suite.sessionIds.length}>
                      <GitPullRequest /> Pull request
                    </Button>
                    <Button size="sm" variant="primary" loading={running === suite.id} disabled={!suite.sessionIds.length} onClick={() => void run(suite.id)}>
                      <Play className="fill-current" /> Run suite
                    </Button>
                  </div>
                  <Card className="mb-6 divide-y divide-line overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <span className="text-[12px] font-semibold text-subtle uppercase">Sessions</span>
                      <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
                        <Plus /> Add sessions
                      </Button>
                    </div>
                    {suite.sessionIds.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">Add sessions, or wait for passed sessions to join automatically.</p>}
                    {suite.sessionIds.map((id) => {
                      const s = byId.get(id)
                      return (
                        <div key={id} className="flex items-center gap-3 px-4 py-2.5">
                          <button className="min-w-0 flex-1 text-left" onClick={() => navigate(`/session/${id}`)}>
                            <div className="truncate text-[13px]">{s?.title ?? 'Deleted session'}</div>
                            <div className="text-[11.5px] text-muted">{s ? `${s.stepCount ?? 0} steps · recorded ${relativeTime(s.startedAt)}` : ''}</div>
                          </button>
                          {s?.lastReplay && (
                            <Badge tone={RUN_TONE[s.lastReplay.status]} className="capitalize">
                              {s.lastReplay.status}
                            </Badge>
                          )}
                          <Button size="icon-sm" variant="ghost" aria-label="Remove from suite" onClick={() => void save({ ...suite, sessionIds: suite.sessionIds.filter((x) => x !== id) })}>
                            <X />
                          </Button>
                        </div>
                      )
                    })}
                  </Card>
                  <div className="mb-2 text-[12px] font-semibold text-subtle uppercase">Run history</div>
                  <Card className="divide-y divide-line overflow-hidden">
                    {runs.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">Not run yet.</p>}
                    {runs.map((r) => (
                      <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-[12.5px]">
                        <Badge tone={RUN_TONE[r.status]} className="capitalize">
                          {r.status}
                        </Badge>
                        <span className="flex-1 text-muted">
                          {r.children?.length ?? 0} sessions · {relativeTime(r.startedAt)}
                          {r.flakySteps.length ? ` · ${r.flakySteps.length} flaky steps` : ''}
                        </span>
                        <span className="text-subtle tabular-nums">{r.endedAt ? `${Math.round((r.endedAt - r.startedAt) / 1000)} s` : ''}</span>
                      </div>
                    ))}
                  </Card>
                  <div className="mt-6 flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-fail"
                      onClick={() => {
                        if (window.confirm(`Delete suite "${suite.name}"? Sessions are kept.`)) void api.suites.remove(suite.id).then(() => {
                          setSelected(null)
                          void load()
                        })
                      }}
                    >
                      <Trash2 /> Delete suite
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Gate>
      <NewSuiteDialog open={creating} onOpenChange={setCreating} projects={projects} onCreated={(s) => void load().then(() => setSelected(s.id))} />
      {suite && (
        <AddSessionsDialog
          open={adding}
          onOpenChange={setAdding}
          sessions={sessions.filter((s) => s.status === 'ended' && !suite.sessionIds.includes(s.id) && s.mode !== 'screen')}
          onAdd={(ids) => void save({ ...suite, sessionIds: [...suite.sessionIds, ...ids] })}
        />
      )}
      {suite && <PullRequestDialog open={pr} onOpenChange={setPr} sessionIds={suite.sessionIds} defaultRepo={projects.find((p) => p.id === suite.projectId)?.repo} />}
    </div>
  )
}

function NewSuiteDialog({ open, onOpenChange, projects, onCreated }: { open: boolean; onOpenChange(v: boolean): void; projects: Project[]; onCreated(s: Suite): void }) {
  const [name, setName] = useState('')
  const [projectId, setProjectId] = useState('')
  const [autoAdd, setAutoAdd] = useState(true)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New regression suite"
      footer={
        <Button
          variant="primary"
          disabled={!name.trim()}
          onClick={async () => {
            try {
              const s = await api.suites.save({ name: name.trim(), projectId: projectId || null, autoAdd, sessionIds: [] })
              onCreated(s)
              onOpenChange(false)
              setName('')
            } catch (err) {
              toast.error(errorMessage(err))
            }
          }}
        >
          Create suite
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Name" htmlFor="ns-name">
          <Input id="ns-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout regression" />
        </Field>
        <Field label="Project" htmlFor="ns-proj" hint="With a project, only that project's sessions are added automatically.">
          <Select id="ns-proj" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Any project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <Switch checked={autoAdd} label="Auto-add" onCheckedChange={setAutoAdd} /> Add every session that passes
        </label>
      </div>
    </Dialog>
  )
}

function AddSessionsDialog({ open, onOpenChange, sessions, onAdd }: { open: boolean; onOpenChange(v: boolean): void; sessions: Session[]; onAdd(ids: string[]): void }) {
  const [picked, setPicked] = useState<string[]>([])
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add sessions"
      footer={
        <Button
          variant="primary"
          disabled={!picked.length}
          onClick={() => {
            onAdd(picked)
            setPicked([])
            onOpenChange(false)
          }}
        >
          Add {picked.length || ''}
        </Button>
      }
    >
      <div className="flex max-h-[50vh] flex-col overflow-y-auto">
        {sessions.length === 0 && <p className="py-6 text-center text-[13px] text-muted">No other recorded browser sessions.</p>}
        {sessions.map((s) => (
          <label key={s.id} className="flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-hover">
            <input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} className="accent-[var(--accent)]" />
            <span className="min-w-0 flex-1 truncate text-[13px]">{s.title}</span>
            {(s.failureCount ?? 0) > 0 ? <Badge tone="fail">{s.failureCount} failed</Badge> : <Badge tone="pass">Passed</Badge>}
          </label>
        ))}
      </div>
    </Dialog>
  )
}
