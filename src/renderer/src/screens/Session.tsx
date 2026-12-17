import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { toast } from 'sonner'
import { DropdownMenu, Tabs } from 'radix-ui'
import {
  Bug,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Code2,
  Download,
  FileText,
  FolderDown,
  GitPullRequest,
  MessageSquare,
  Pause,
  ScanEye,
  PenLine,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react'
import type { ScriptResult, SessionBundle } from '@shared/api'
import { locatorToCode } from '@shared/locators'
import { reportStats } from '@shared/report'
import { INTEGRATIONS, TESTMGMT_IDS } from '@shared/integrations'
import { testCasesToMarkdown } from '@shared/testcases'
import type { CaptureEvent, Defect, MediaItem, Project, ScriptFramework, Step, TestCase, TestCaseFormat, TestMgmtKind } from '@shared/types'
import { Annotator } from '@/components/Annotator'
import { CodeView } from '@/components/CodeView'
import { DefectComposer } from '@/components/DefectComposer'
import { PullRequestDialog } from '@/components/session/PullRequestDialog'
import { ReplayPanel } from '@/components/session/ReplayPanel'
import { SessionActions, TestMgmtDialog } from '@/components/session/SessionActions'
import { VideoPanel } from '@/components/session/VideoPanel'
import { PageHeader } from '@/components/PageHeader'
import { ACTION_ICON, STATUS_COLOR, Screenshot, StatusIcon } from '@/components/StepVisuals'
import { Badge, Button, Card, EmptyState, Field, Input, Select, Spinner, Textarea, Tip } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useNow, useStore } from '@/lib/store'
import { cn, errorMessage, formatDuration, hostOf, relativeTime } from '@/lib/utils'

type Tab = 'steps' | 'cases' | 'script' | 'video' | 'replay' | 'defects' | 'network'

/** The guide that the "?" in the header opens, for each tab. */
const TAB_GUIDE: Record<Tab, string> = {
  steps: 'session-workspace',
  cases: 'test-cases',
  script: 'automated-scripts',
  video: 'video-and-replay-clips',
  replay: 'replay-and-healing',
  defects: 'defects',
  network: 'console-network-checks',
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id)
  if (i === -1) return [...list, item]
  const next = list.slice()
  next[i] = item
  return next
}

export function SessionScreen() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { recorder } = useStore()
  const [bundle, setBundle] = useState<SessionBundle | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('steps')
  const [selected, setSelected] = useState<string | null>(null)
  const [composer, setComposer] = useState<{ open: boolean; stepId: string | null; existing?: Defect | null }>({ open: false, stepId: null })
  const live = recorder.sessionId === id && recorder.status !== 'idle'
  const wasLive = useRef(false)

  const load = useCallback(async () => {
    if (!id) return
    const b = await api.sessions.get(id)
    setBundle(b)
    if (b && !selected) setSelected(b.steps.find((s) => s.status === 'failed')?.id ?? b.steps[0]?.id ?? null)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSelected(null)
    void load()
  }, [load])

  // Live updates while this session is recording.
  useEffect(() => {
    if (!id) return
    const offStep = api.on('recorder:step', (s) => {
      const step = s as Step
      if (step.sessionId !== id) return
      setBundle((b) => (b ? { ...b, steps: upsert(b.steps, step).sort((a, c) => a.index - c.index) } : b))
      setSelected((cur) => (wasLive.current ? step.id : (cur ?? step.id)))
    })
    const offEvent = api.on('recorder:event', (e) => {
      const ev = e as CaptureEvent
      if (ev.sessionId !== id) return
      setBundle((b) => (b ? { ...b, events: [...b.events, ev] } : b))
    })
    return () => {
      offStep()
      offEvent()
    }
  }, [id])

  useEffect(() => {
    if (wasLive.current && !live) void load()
    wasLive.current = live
  }, [live, load])

  if (bundle === undefined) {
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner />
      </div>
    )
  }
  if (bundle === null) {
    return (
      <EmptyState
        icon={<XCircle />}
        title="Session not found"
        body="It may have been deleted."
        action={
          <Button onClick={() => navigate('/sessions')} variant="primary">
            Back to sessions
          </Button>
        }
      />
    )
  }

  const { session, steps, events, defects } = bundle
  const stats = reportStats(steps)
  const failures = events.filter((e) => e.isFailure).length

  const openComposer = (stepId: string | null, existing?: Defect) => setComposer({ open: true, stepId, existing: existing ?? null })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        help={TAB_GUIDE[tab]}
        title={<TitleEditor id={session.id} title={session.title} onSaved={load} />}
        subtitle={
          <span className="flex items-center gap-1.5">
            {hostOf(session.startUrl)} · {session.type} · {relativeTime(session.startedAt)}
            {session.environment && <> · {session.environment}</>}
            {session.build && <> · build {session.build}</>}
          </span>
        }
        actions={live ? <LiveControls /> : <SessionActions bundle={bundle} onDefect={() => openComposer(selected)} onDeleted={() => navigate('/sessions')} onChanged={load} />}
      >
        <div className="no-drag hidden items-center gap-3 text-[12px] text-muted xl:flex">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-pass" />
            {stats.passed} passed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-fail" />
            {stats.failed} failed
          </span>
          {failures > 0 && <span>{failures} console/network issues</span>}
        </div>
      </PageHeader>

      <Tabs.Root value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
        <Tabs.List className="flex h-10 shrink-0 items-end gap-1 border-b border-line px-5" aria-label="Session views">
          {(
            [
              ['steps', t('session.tab.steps'), steps.length],
              ['cases', t('session.tab.cases')],
              ['script', t('session.tab.script')],
              ['video', 'Video', bundle.media.filter((m) => m.kind === 'video' || m.kind === 'clip').length || undefined],
              ['replay', 'Replay', bundle.runs.length || undefined],
              ['defects', t('session.tab.defects'), defects.length],
              ['network', t('session.tab.network'), failures || undefined],
            ] as [Tab, string, number?][]
          ).map(([value, label, count]) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="relative -mb-px flex h-9 items-center gap-1.5 border-b-2 border-transparent px-2.5 text-[13px] text-muted transition-colors hover:text-fg data-[state=active]:border-accent data-[state=active]:font-medium data-[state=active]:text-fg"
            >
              {label}
              {count ? <span className="rounded-sm bg-hover px-1 text-[11px] text-muted tabular-nums">{count}</span> : null}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="steps" className="min-h-0 flex-1 outline-none">
          <StepsWorkspace bundle={bundle} selected={selected} onSelect={setSelected} live={live} onDefect={(sid) => openComposer(sid)} onChanged={load} />
        </Tabs.Content>
        <Tabs.Content value="cases" className="min-h-0 flex-1 overflow-y-auto outline-none">
          <TestCasesPanel sessionId={session.id} live={live} />
        </Tabs.Content>
        <Tabs.Content value="script" className="min-h-0 flex-1 outline-none">
          <ScriptStudio bundle={bundle} live={live} />
        </Tabs.Content>
        <Tabs.Content value="defects" className="min-h-0 flex-1 overflow-y-auto outline-none">
          <DefectList defects={defects} onOpen={(d) => openComposer(d.stepId ?? null, d)} onNew={() => openComposer(selected)} />
        </Tabs.Content>
        <Tabs.Content value="video" className="min-h-0 flex-1 outline-none">
          <VideoPanel bundle={bundle} />
        </Tabs.Content>
        <Tabs.Content value="replay" className="min-h-0 flex-1 outline-none">
          <ReplayPanel bundle={bundle} live={live} onChanged={load} />
        </Tabs.Content>
        <Tabs.Content value="network" className="min-h-0 flex-1 outline-none">
          <EventsPanel events={events} steps={steps} />
        </Tabs.Content>
      </Tabs.Root>

      <DefectComposer
        open={composer.open}
        onOpenChange={(open) => setComposer((c) => ({ ...c, open }))}
        bundle={bundle}
        stepId={composer.stepId}
        existing={composer.existing}
        onChanged={load}
      />
    </div>
  )
}

function TitleEditor({ id, title, onSaved }: { id: string; title: string; onSaved(): void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(title)
  useEffect(() => setValue(title), [title])
  if (!editing)
    return (
      <button className="no-drag max-w-[46vw] truncate rounded-sm text-left hover:bg-hover" onClick={() => setEditing(true)} title="Rename">
        {title}
      </button>
    )
  const commit = async () => {
    setEditing(false)
    if (value.trim() && value !== title) {
      await api.sessions.rename(id, value.trim())
      onSaved()
    }
  }
  return (
    <input
      autoFocus
      className="no-drag w-[40vw] rounded-sm bg-hover px-1 text-[15px] font-semibold outline-none"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void commit()
        if (e.key === 'Escape') {
          setValue(title)
          setEditing(false)
        }
      }}
    />
  )
}

function LiveControls() {
  const { recorder } = useStore()
  const now = useNow(1000)
  const elapsed = recorder.startedAt ? now - recorder.startedAt - recorder.pausedMs : 0
  const paused = recorder.status === 'paused'
  return (
    <>
      <span className="mr-1 flex items-center gap-2 font-mono text-[13px] tabular-nums">
        <span className={cn('size-2 rounded-full', paused ? 'bg-warn' : 'animate-pulse bg-fail')} />
        {formatDuration(elapsed)}
      </span>
      <Button size="sm" variant={recorder.assertMode ? 'primary' : 'secondary'} onClick={() => void api.recorder.toggleAssert()}>
        <CheckCircle2 /> {recorder.assertMode ? 'Click an element…' : t('session.assert')}
      </Button>
      <Button size="sm" onClick={() => void (paused ? api.recorder.resume() : api.recorder.pause())}>
        {paused ? <Play /> : <Pause />} {paused ? t('session.resume') : t('session.pause')}
      </Button>
      <Button size="sm" variant="danger" onClick={() => void api.recorder.stop()}>
        <Square className="fill-current" /> {t('session.stop')}
      </Button>
    </>
  )
}

// ---------- Steps workspace: timeline · media · details ----------

function StepsWorkspace({
  bundle,
  selected,
  onSelect,
  live,
  onDefect,
  onChanged,
}: {
  bundle: SessionBundle
  selected: string | null
  onSelect(id: string): void
  live: boolean
  onDefect(stepId: string): void
  onChanged(): void
}) {
  const { steps, events } = bundle
  const step = steps.find((s) => s.id === selected) ?? null
  const listRef = useRef<HTMLDivElement>(null)
  const [annotate, setAnnotate] = useState(false)

  useEffect(() => {
    listRef.current?.querySelector(`[data-step="${selected}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = steps.findIndex((s) => s.id === selected)
    const next = steps[Math.min(steps.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (next) onSelect(next.id)
  }

  if (!steps.length) {
    return (
      <EmptyState
        icon={live ? <Spinner className="size-6 text-accent" /> : <FileText />}
        title={live ? 'Recording… waiting for your first action' : 'No steps recorded'}
        body={live ? 'Click, type and navigate in the browser window. Each action appears here as a step with a screenshot.' : 'This session ended before any actions were captured.'}
      />
    )
  }

  const failuresByStep = new Map<string, CaptureEvent[]>()
  for (const e of events) if (e.isFailure && e.stepId) failuresByStep.set(e.stepId, [...(failuresByStep.get(e.stepId) ?? []), e])

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(280px,340px)_1fr_minmax(280px,340px)]">
      <div ref={listRef} tabIndex={0} onKeyDown={onKey} className="min-h-0 overflow-y-auto border-r border-line p-2 outline-none" role="listbox" aria-label="Steps">
        <AnimatePresence initial={false}>
          {steps.map((s) => {
            const Icon = ACTION_ICON[s.action]
            const active = s.id === selected
            return (
              <motion.button
                layout="position"
                key={s.id}
                data-step={s.id}
                role="option"
                aria-selected={active}
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                onClick={() => onSelect(s.id)}
                className={cn('group relative mb-1 flex w-full gap-2.5 rounded-md p-2 text-left transition-colors', active ? 'bg-active' : 'hover:bg-hover')}
              >
                <span className={cn('absolute top-2 bottom-2 left-0 w-[3px] rounded-full', STATUS_COLOR[s.status], s.status === 'passed' && 'opacity-40')} />
                <div className="relative w-[88px] shrink-0 overflow-hidden rounded-[5px] border border-line bg-hover">
                  {s.screenshotId ? (
                    <img src={api.media.url(s.screenshotId)} alt="" className="aspect-[16/10] w-full object-cover object-top" loading="lazy" />
                  ) : (
                    <div className="grid aspect-[16/10] place-items-center text-subtle">
                      <Icon className="size-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-subtle">
                    <span className="font-mono tabular-nums">{String(s.index + 1).padStart(2, '0')}</span>
                    <Icon className="size-3" />
                    <span className="capitalize">{s.action === 'note' && s.noteTag ? s.noteTag : s.action}</span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug">{s.description}</div>
                  {s.flags.length > 0 && <div className="mt-1 truncate text-[11px] text-fail">{s.flags[0]}</div>}
                </div>
              </motion.button>
            )
          })}
        </AnimatePresence>
      </div>

      <div className="flex min-h-0 flex-col overflow-y-auto bg-bg p-5 [[data-platform=darwin]_&]:bg-bg">
        {step ? (
          <>
            <div className="mb-3 flex items-center gap-2">
              <StatusIcon status={step.status} />
              <span className="truncate text-[13px] font-medium">{step.description}</span>
              <div className="flex-1" />
              {step.screenshotId && !live && (
                <Button size="sm" variant="ghost" onClick={() => setAnnotate(true)}>
                  <PenLine /> Annotate
                </Button>
              )}
            </div>
            <Card className="overflow-hidden">
              <Screenshot step={step} />
            </Card>
            <div className="mt-2 truncate font-mono text-[11.5px] text-subtle selectable">{step.url}</div>
            {(failuresByStep.get(step.id) ?? []).length > 0 && (
              <div className="mt-4 flex flex-col gap-1.5">
                {failuresByStep.get(step.id)!.map((e) => (
                  <div key={e.id} className="rounded-md border border-fail/25 bg-fail/6 px-3 py-2 font-mono text-[11.5px] break-all text-fail selectable">
                    <span className="mr-2 font-sans text-[10.5px] font-semibold tracking-wide uppercase">{e.kind}</span>
                    {e.text.split('\n')[0]}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="grid flex-1 place-items-center text-[13px] text-subtle">Select a step</div>
        )}
      </div>

      <div className="min-h-0 overflow-y-auto border-l border-line p-4">
        {step && <StepDetails key={step.id} step={step} media={bundle.media} live={live} onDefect={() => onDefect(step.id)} onChanged={onChanged} />}
      </div>

      {step && (
        <Annotator
          open={annotate}
          onOpenChange={setAnnotate}
          mediaId={step.screenshotId ?? null}
          sessionId={bundle.session.id}
          stepId={step.id}
          onSaved={() => {
            toast.success('Annotated copy saved. Attach it from the defect composer.')
            onChanged()
          }}
        />
      )}
    </div>
  )
}

function StepDetails({ step, media, live, onDefect, onChanged }: { step: Step; media: MediaItem[]; live: boolean; onDefect(): void; onChanged(): void }) {
  const clips = media.filter((m) => m.kind === 'clip' && m.stepId === step.id)
  const [comment, setComment] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [description, setDescription] = useState(step.description)
  const dirty = description !== step.description

  const save = async (patch: Partial<Step>) => {
    await api.sessions.updateStep({ ...step, ...patch })
    onChanged()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Badge tone={step.status === 'failed' ? 'fail' : step.status === 'warning' ? 'warn' : step.status === 'passed' ? 'pass' : 'neutral'} className="capitalize">
          {step.status}
        </Badge>
        <span className="text-[11.5px] text-subtle">{new Date(step.timestamp).toLocaleTimeString()}</span>
      </div>

      <Field label="Description" htmlFor="sd-desc">
        <Textarea id="sd-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} disabled={live} />
        {dirty && (
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setDescription(step.description)}>
              Reset
            </Button>
            <Button size="sm" variant="primary" onClick={() => void save({ description })}>
              Save
            </Button>
          </div>
        )}
      </Field>

      {step.value !== undefined && !step.secret && (
        <Field label="Value" htmlFor="sd-val">
          <Input id="sd-val" value={step.value} readOnly className="font-mono text-[12px]" />
        </Field>
      )}
      {step.secret && <p className="rounded-md bg-hover px-3 py-2 text-[12px] text-muted">Secret value hidden. Scripts read it from an environment variable.</p>}

      {step.locators.length > 0 && (
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Locators</div>
          <div className="flex flex-col gap-1">
            {step.locators.map((l, i) => (
              <Tip key={i} content="Copy">
                <button
                  onClick={() => void navigator.clipboard.writeText(locatorToCode(l)).then(() => toast.success('Locator copied'))}
                  className="flex items-center gap-2 rounded-sm px-2 py-1 text-left font-mono text-[11px] text-muted hover:bg-hover"
                >
                  <span className={cn('rounded-[3px] px-1 font-sans text-[10px] font-semibold uppercase', i === 0 ? 'bg-accent-soft text-accent' : 'bg-hover')}>{l.kind}</span>
                  <span className="truncate">{locatorToCode(l).replace(/^page\./, '')}</span>
                </button>
              </Tip>
            ))}
          </div>
        </div>
      )}

      {(step.flaky || step.healedFrom) && (
        <div className="flex flex-wrap gap-1.5">
          {step.flaky && <Badge tone="warn">Flaky in replay</Badge>}
          {step.healedFrom && <Badge tone="accent">Locator healed</Badge>}
        </div>
      )}

      {step.audioId && (
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Voice note</div>
          <audio controls src={api.media.url(step.audioId)} className="w-full" />
          {step.transcript && <p className="mt-2 text-[12.5px] leading-relaxed selectable">{step.transcript}</p>}
        </div>
      )}

      {clips.map((c) => (
        <div key={c.id}>
          <div className="mb-1.5 text-[12px] font-medium text-muted">{c.label ?? 'Instant replay'}</div>
          <video controls src={api.media.url(c.id)} className="w-full rounded-md border border-line bg-black" />
        </div>
      ))}

      {step.flags.length > 0 && (
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Why it was flagged</div>
          <ul className="flex flex-col gap-1 text-[12px] text-fail">
            {step.flags.map((f) => (
              <li key={f}>• {f}</li>
            ))}
          </ul>
        </div>
      )}

      {!live && step.screenshotId && (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          loading={analyzing}
          onClick={async () => {
            setAnalyzing(true)
            try {
              const text = await api.ai.analyzeScreenshot(step.id)
              toast.message('Screenshot check', { description: text })
              onChanged()
            } catch (err) {
              toast.error('Could not analyze the screenshot', { description: errorMessage(err) })
            } finally {
              setAnalyzing(false)
            }
          }}
        >
          <ScanEye /> Check screenshot with AI
        </Button>
      )}

      {!live && (
        <div className="border-t border-line pt-4">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <MessageSquare className="size-3.5" /> Debrief comments
          </div>
          <div className="flex flex-col gap-2">
            {(step.comments ?? []).map((c) => (
              <div key={c.id} className="rounded-md bg-elev px-2.5 py-2 text-[12.5px]">
                <div className="mb-0.5 text-[11px] text-subtle">
                  {c.author} · {relativeTime(c.timestamp)}
                </div>
                <div className="selectable">{c.text}</div>
              </div>
            ))}
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault()
                if (!comment.trim()) return
                void api.sessions.addComment(step.sessionId, step.id, comment.trim()).then(() => {
                  setComment('')
                  onChanged()
                }, (err) => toast.error(errorMessage(err)))
              }}
            >
              <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment" aria-label="Add a comment" />
              <Button type="submit" size="sm" disabled={!comment.trim()}>
                Post
              </Button>
            </form>
          </div>
        </div>
      )}

      {!live && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <Button variant="primary" onClick={onDefect}>
            <Bug /> Draft defect from this step
          </Button>
          <div className="grid grid-cols-2 gap-2">
            {step.status === 'failed' ? (
              <Button size="sm" onClick={() => void save({ status: 'passed' })}>
                <CheckCircle2 /> Mark passed
              </Button>
            ) : (
              <Button size="sm" onClick={() => void save({ status: 'failed' })}>
                <XCircle /> Mark failed
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                if (window.confirm('Remove this step from the session?')) void api.sessions.deleteStep(step.id).then(onChanged)
              }}
            >
              <Trash2 /> Remove
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------- Test cases ----------

const CASE_FORMATS: { id: TestCaseFormat; label: string; hint: string }[] = [
  { id: 'csv', label: 'CSV', hint: 'Import into TestRail, Xray, Zephyr Scale, Testmo or Qase' },
  { id: 'xlsx', label: 'Excel (.xlsx)', hint: 'Import into qTest, or attach to a ticket' },
  { id: 'md', label: 'Markdown', hint: 'Jira, Confluence, GitHub, wikis' },
  { id: 'feature', label: 'Gherkin (.feature)', hint: 'Cucumber, Xray and Zephyr BDD' },
  { id: 'json', label: 'JSON', hint: 'Scripts and APIs' },
]
const menuItem = 'flex cursor-default items-start gap-2 rounded-sm px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-hover'

function TestCasesPanel({ sessionId, live }: { sessionId: string; live: boolean }) {
  const { settings } = useStore()
  const navigate = useNavigate()
  const [cases, setCases] = useState<TestCase[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [usedAi, setUsedAi] = useState(false)
  const [pushOpen, setPushOpen] = useState(false)
  const tms = (TESTMGMT_IDS as TestMgmtKind[]).filter((k) => settings?.integrations[k as 'jira']?.enabled)

  const generate = useCallback(
    async (useAi: boolean) => {
      setBusy(true)
      try {
        const res = await api.artifacts.testCases(sessionId, useAi)
        setCases(res.cases)
        setUsedAi(res.usedAi)
        if (res.warning) toast.warning(res.warning)
      } catch (err) {
        toast.error('Could not build test cases', { description: errorMessage(err) })
      } finally {
        setBusy(false)
      }
    },
    [sessionId],
  )

  useEffect(() => {
    if (!live) void generate(false)
  }, [generate, live])

  if (live) return <EmptyState icon={<FileText />} title="Test cases are built when you stop recording" body="Tracewise turns your whole session into an end-to-end manual test case with expected results." />
  if (!cases) return <div className="grid h-40 place-items-center"><Spinner /></div>
  if (!cases.length) return <EmptyState icon={<FileText />} title="No test case yet" body="This session has no recorded actions to turn into a test case." />

  const download = async (format: TestCaseFormat) => {
    setSaving(true)
    try {
      const path = await api.artifacts.exportTestCases(sessionId, cases, format)
      if (path) toast.success('Test cases saved', { description: path })
    } catch (err) {
      toast.error('Could not save the test cases', { description: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }
  const stepCount = cases.reduce((n, c) => n + c.steps.length, 0)

  return (
    <div className="mx-auto max-w-4xl px-6 py-6">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="mb-1 basis-full">
          <h2 className="text-[15px] font-semibold tracking-tight">
            {cases.length === 1 ? 'End-to-end test case' : `${cases.length} test cases`} · {stepCount} steps
          </h2>
          <p className="text-[12.5px] text-muted">{usedAi ? 'Written by AI from your recorded steps.' : 'Built from your recorded steps, in the order you performed them. Rewrite with AI for clearer wording.'}</p>
        </div>
        <Button size="sm" onClick={() => void generate(true)} loading={busy}>
          <Sparkles /> {usedAi ? 'Regenerate' : 'Rewrite with AI'}
        </Button>
        <Button size="sm" onClick={() => void navigator.clipboard.writeText(testCasesToMarkdown(cases)).then(() => toast.success('Copied as Markdown'))}>
          <Clipboard /> Copy
        </Button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button size="sm" loading={saving}>
              <Download /> Download <ChevronDown className="-mr-1 opacity-70" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-64 rounded-md border border-line bg-panel p-1 shadow-lg">
              {CASE_FORMATS.map((f) => (
                <DropdownMenu.Item key={f.id} className={menuItem} onSelect={() => void download(f.id)}>
                  <div>
                    <div>{f.label}</div>
                    <div className="text-[11.5px] text-subtle">{f.hint}</div>
                  </div>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {tms.length ? (
          <Button size="sm" variant="primary" onClick={() => setPushOpen(true)}>
            <Upload /> Push to {tms.length === 1 ? INTEGRATIONS.find((i) => i.id === tms[0])!.name : 'test management'}
          </Button>
        ) : (
          <Tip content="Connect Xray, Zephyr Scale, TestRail, qTest, Testmo or Qase to upload test cases directly.">
            <Button size="sm" variant="ghost" onClick={() => navigate('/settings/integrations')}>
              <Upload /> Connect test management
            </Button>
          </Tip>
        )}
      </div>
      <div className="flex flex-col gap-4">
        {cases.map((c) => (
          <Card key={c.id} className="overflow-hidden">
            <div className="flex items-baseline gap-2 border-b border-line px-4 py-3">
              <span className="font-mono text-[11.5px] text-subtle">{c.id}</span>
              <span className="text-[13.5px] font-medium">{c.title}</span>
            </div>
            {c.preconditions.length > 0 && <div className="border-b border-line px-4 py-2 text-[12px] text-muted">Preconditions: {c.preconditions.join('; ')}</div>}
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] text-subtle uppercase">
                  <th className="w-10 px-4 py-2 font-medium">#</th>
                  <th className="px-2 py-2 font-medium">Action</th>
                  <th className="px-2 py-2 font-medium">Data</th>
                  <th className="px-4 py-2 font-medium">Expected result</th>
                </tr>
              </thead>
              <tbody>
                {c.steps.map((s, i) => (
                  <tr key={i} className="border-t border-line align-top">
                    <td className="px-4 py-2 font-mono text-subtle">{i + 1}</td>
                    <td className="px-2 py-2">{s.action}</td>
                    <td className="px-2 py-2 font-mono text-[11.5px] text-muted">{s.data}</td>
                    <td className="px-4 py-2 text-muted">{s.expected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
      <TestMgmtDialog open={pushOpen} onOpenChange={setPushOpen} sessionId={sessionId} kinds={tms} cases={cases} />
    </div>
  )
}

// ---------- Script studio ----------

const FRAMEWORKS: { id: ScriptFramework; label: string }[] = [
  { id: 'playwright-ts', label: 'Playwright · TypeScript' },
  { id: 'playwright-js', label: 'Playwright · JavaScript' },
  { id: 'cypress', label: 'Cypress' },
  { id: 'selenium-java', label: 'Selenium · Java' },
  { id: 'selenium-python', label: 'Selenium · Python' },
  { id: 'selenium-csharp', label: 'Selenium · C#' },
]

function ScriptStudio({ bundle, live }: { bundle: SessionBundle; live: boolean }) {
  const { settings } = useStore()
  const [framework, setFramework] = useState<ScriptFramework>(settings?.script.framework ?? 'playwright-ts')
  const [prOpen, setPrOpen] = useState(false)
  const [result, setResult] = useState<(ScriptResult & { usedAi: boolean }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [activeStep, setActiveStep] = useState<string | null>(null)
  const id = bundle.session.id
  const stepsKey = bundle.steps.map((s) => `${s.id}:${s.description}`).join('|')

  const generate = useCallback(
    async (useAi: boolean) => {
      setBusy(true)
      try {
        const res = await api.artifacts.script(id, useAi, framework)
        setResult(res)
        if (res.warning) toast.warning(res.warning)
      } catch (err) {
        toast.error('Could not generate the script', { description: errorMessage(err) })
      } finally {
        setBusy(false)
      }
    },
    [id, framework],
  )

  useEffect(() => {
    void generate(false)
  }, [generate, stepsKey])
  const [repoDefault, setRepoDefault] = useState<Project['repo']>()
  useEffect(() => {
    if (!bundle.session.projectId) return
    void api.projects.list().then((ps) => setRepoDefault(ps.find((p) => p.id === bundle.session.projectId)?.repo))
  }, [bundle.session.projectId])

  const mapped = useMemo(() => bundle.steps.filter((s) => result?.stepLines[s.id]), [bundle.steps, result])

  if (!result) return <div className="grid h-40 place-items-center"><Spinner /></div>

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(240px,300px)_1fr]">
      <div className="min-h-0 overflow-y-auto border-r border-line p-2">
        <div className="px-2 pt-1 pb-2 text-[11px] font-semibold tracking-wide text-subtle uppercase">Step map</div>
        {result.usedAi ? (
          <p className="px-2 text-[12px] text-muted">The AI-refined script no longer maps line by line. Regenerate the recorded version to see the map.</p>
        ) : (
          mapped.map((s) => (
            <button
              key={s.id}
              onClick={() => setActiveStep(s.id)}
              className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors', activeStep === s.id ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-hover')}
            >
              <span className="w-8 shrink-0 font-mono text-[11px] text-subtle">L{result.stepLines[s.id]}</span>
              <span className="line-clamp-2">{s.description}</span>
            </button>
          ))
        )}
      </div>
      <div className="flex min-h-0 flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
          <Badge tone={result.usedAi ? 'accent' : 'neutral'}>{result.usedAi ? 'AI refined' : 'Recorded'}</Badge>
          <Select value={framework} onChange={(e) => setFramework(e.target.value as ScriptFramework)} className="h-7 w-52 text-[12px]" aria-label="Framework">
            {FRAMEWORKS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </Select>
          <span className="truncate font-mono text-[11.5px] text-subtle">{result.path}</span>
          {live && <Badge tone="fail">Live</Badge>}
          <div className="flex-1" />
          {result.usedAi ? (
            <Button size="sm" variant="ghost" onClick={() => void generate(false)} loading={busy}>
              Show recorded version
            </Button>
          ) : (
            <Button size="sm" onClick={() => void generate(true)} loading={busy} disabled={live}>
              <Sparkles /> Refine with AI
            </Button>
          )}
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(result.code).then(() => toast.success('Script copied'))}>
            <Clipboard /> Copy
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              void api.artifacts.saveScript(id, result.code).then((p) => p && toast.success('Script saved', { description: p }), (err) => toast.error('Save failed', { description: errorMessage(err) }))
            }
          >
            <Download /> Save file
          </Button>
          <Button
            size="sm"
            onClick={() =>
              void api.artifacts.exportProject(id, framework).then(
                (p) => p && toast.success('Test project exported', { description: p, action: { label: 'Open', onClick: () => void api.app.openPath(p) } }),
                (err) => toast.error('Export failed', { description: errorMessage(err) }),
              )
            }
          >
            <FolderDown /> Export project
          </Button>
          <Button size="sm" onClick={() => setPrOpen(true)} disabled={live} title="Open a pull request">
            <GitPullRequest /> Pull request
          </Button>
        </div>
        <PullRequestDialog open={prOpen} onOpenChange={setPrOpen} sessionIds={[id]} defaultRepo={repoDefault} />
        {result.envVars.length > 0 && (
          <div className="border-b border-line bg-warn/8 px-4 py-2 text-[12px] text-warn">
            Secrets are read from environment variables: <span className="font-mono">{result.envVars.join(', ')}</span>
          </div>
        )}
        <CodeView code={result.code} activeLine={activeStep ? result.stepLines[activeStep] : undefined} className="min-h-0 flex-1 bg-bg" />
      </div>
    </div>
  )
}

// ---------- Defects & events ----------

function DefectList({ defects, onOpen, onNew }: { defects: Defect[]; onOpen(d: Defect): void; onNew(): void }) {
  if (!defects.length)
    return (
      <EmptyState
        icon={<Bug />}
        title="No defects yet"
        body="Select a failed step and draft a defect. Tracewise writes the title, steps to reproduce, expected and actual results."
        action={
          <Button variant="primary" onClick={onNew}>
            <Bug /> Draft defect
          </Button>
        }
      />
    )
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-2 px-6 py-6">
      {defects.map((d) => (
        <button key={d.id} onClick={() => onOpen(d)} className="flex items-center gap-3 rounded-lg border border-line bg-panel p-3.5 text-left shadow-sm transition-colors hover:bg-hover">
          <Bug className={cn('size-4', d.severity === 'blocker' || d.severity === 'critical' ? 'text-fail' : 'text-warn')} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium">{d.title}</div>
            <div className="text-[12px] text-muted capitalize">
              {d.severity} · {relativeTime(d.createdAt)}
            </div>
          </div>
          {d.status === 'filed' ? <Badge tone="pass">{d.trackerKey}</Badge> : <Badge>Draft</Badge>}
        </button>
      ))}
    </div>
  )
}

function EventsPanel({ events, steps }: { events: CaptureEvent[]; steps: Step[] }) {
  const [filter, setFilter] = useState<'issues' | 'all'>('issues')
  const [query, setQuery] = useState('')
  const stepIndex = new Map(steps.map((s) => [s.id, s.index + 1]))
  const shown = events.filter((e) => (filter === 'all' || e.isFailure || e.level !== 'info') && (!query || e.text.toLowerCase().includes(query.toLowerCase())))
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
        <div className="flex rounded-md border border-line p-0.5" role="radiogroup" aria-label="Filter">
          {(['issues', 'all'] as const).map((f) => (
            <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cn('h-6 rounded-sm px-2 text-[12px] capitalize', filter === f ? 'bg-active font-medium' : 'text-muted')}>
              {f === 'issues' ? 'Errors & warnings' : 'All requests'}
            </button>
          ))}
        </div>
        <Input placeholder="Filter…" value={query} onChange={(e) => setQuery(e.target.value)} className="h-7 w-56" />
        <span className="ml-auto text-[12px] text-subtle">{shown.length} events</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto font-mono text-[11.5px] selectable">
        {shown.length === 0 && <div className="py-12 text-center font-sans text-[13px] text-muted">No console or network problems captured.</div>}
        {shown.map((e) => (
          <div key={e.id} className={cn('flex gap-3 border-b border-line px-4 py-1.5', e.isFailure && 'bg-fail/5')}>
            <span className="w-16 shrink-0 text-subtle">{new Date(e.timestamp).toLocaleTimeString([], { hour12: false })}</span>
            <span className="w-10 shrink-0 text-subtle">{e.stepId ? `#${stepIndex.get(e.stepId)}` : ''}</span>
            <span className={cn('w-20 shrink-0 font-sans text-[10.5px] font-semibold tracking-wide uppercase', e.level === 'error' ? 'text-fail' : e.level === 'warning' ? 'text-warn' : 'text-subtle')}>{e.kind}</span>
            <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">{e.text}</span>
            {e.data?.durationMs !== undefined && <span className="shrink-0 text-subtle">{e.data.durationMs} ms</span>}
          </div>
        ))}
      </div>
    </div>
  )
}
