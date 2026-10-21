import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { AppWindow, Compass, Globe, ListChecks, Monitor, Play, Plus, Search, Sparkles, X } from 'lucide-react'
import type { StoryRef } from '@shared/api'
import type { BrowserChannel, CaptureMode, Project, SessionType } from '@shared/types'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { EditionBadge } from './Gate'
import { Button, Dialog, Field, Input, Select, Textarea } from './ui'

const TYPES: { id: SessionType; label: string; hint: string; icon: typeof ListChecks }[] = [
  { id: 'scripted', label: 'Scripted run', hint: 'Follow a test case or story', icon: ListChecks },
  { id: 'exploratory', label: 'Exploratory', hint: 'Time-boxed charter', icon: Compass },
  { id: 'free', label: 'Free test', hint: 'Just record', icon: Sparkles },
]

const MODES: { id: CaptureMode; label: string; hint: string; icon: typeof Globe }[] = [
  { id: 'browser', label: 'Browser', hint: 'Chrome or Edge, full detail', icon: Globe },
  { id: 'embedded', label: 'Embedded', hint: 'Quick check in Tracewise', icon: AppWindow },
  { id: 'screen', label: 'Screen', hint: 'Desktop and mobile apps', icon: Monitor },
]

const DEMO_URL = 'https://www.saucedemo.com'

export interface NewSessionPrefill {
  url?: string
  title?: string
  story?: string
  storyUrl?: string
  storySummary?: string
  type?: SessionType
  environment?: string
  build?: string
}

export function NewSessionDialog({ open, onOpenChange, prefill }: { open: boolean; onOpenChange(v: boolean): void; prefill?: NewSessionPrefill }) {
  const { settings, update, recorder } = useStore()
  const navigate = useNavigate()
  const screenOk = useFeature('screenMode')
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState<string>('')
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [type, setType] = useState<SessionType>('scripted')
  const [mode, setMode] = useState<CaptureMode>('browser')
  const [charter, setCharter] = useState('')
  const [timebox, setTimebox] = useState('60')
  const [environment, setEnvironment] = useState('')
  const [build, setBuild] = useState('')
  const [story, setStory] = useState<StoryRef | null>(null)
  const [storyQuery, setStoryQuery] = useState('')
  const [storyResults, setStoryResults] = useState<StoryRef[]>([])
  const [meta, setMeta] = useState<[string, string][]>([])
  const [busy, setBusy] = useState(false)
  const jira = settings?.integrations.jira?.enabled && settings.integrations.jira.hasSecret

  useEffect(() => {
    if (!open) return
    void api.projects.list().then((list) => {
      setProjects(list)
      if (list.length === 1 && !projectId) setProjectId(list[0].id)
    })
    setMode(settings?.capture.mode === 'screen' && !screenOk ? 'browser' : (settings?.capture.mode ?? 'browser'))
    if (prefill?.url) setUrl(prefill.url)
    if (prefill?.title) setTitle(prefill.title)
    if (prefill?.type) setType(prefill.type)
    if (prefill?.environment) setEnvironment(prefill.environment)
    if (prefill?.build) setBuild(prefill.build)
    if (prefill?.story) {
      setStory({ key: prefill.story, summary: prefill.storySummary ?? '', type: '', url: prefill.storyUrl ?? '' })
      if (!prefill.storySummary && jira) {
        void api.trackers.findStories(prefill.story).then((r) => r[0] && setStory(r[0]), () => undefined)
      }
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const project = useMemo(() => projects.find((p) => p.id === projectId) ?? null, [projects, projectId])

  useEffect(() => {
    if (project?.environments[0] && !prefill?.url) {
      setEnvironment(project.environments[0].name)
      setUrl(project.environments[0].baseUrl)
    }
  }, [project]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!storyQuery.trim() || !jira) return setStoryResults([])
    const id = setTimeout(() => {
      api.trackers.findStories(storyQuery).then(setStoryResults, () => setStoryResults([]))
    }, 350)
    return () => clearTimeout(id)
  }, [storyQuery, jira])

  const normalizedUrl = url.trim() && !/^[a-z]+:\/\//i.test(url.trim()) ? `https://${url.trim()}` : url.trim()
  const validUrl = (() => {
    if (mode === 'screen') return true
    try {
      return Boolean(normalizedUrl && new URL(normalizedUrl))
    } catch {
      return false
    }
  })()

  async function start() {
    if (!validUrl) return
    setBusy(true)
    try {
      const host = mode === 'screen' ? 'Screen' : new URL(normalizedUrl).host
      const session = await api.recorder.start({
        projectId: projectId || null,
        title: title.trim() || (story ? `${story.key} ${story.summary}`.trim() : `${host} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
        type,
        mode,
        charter: type === 'exploratory' ? charter || (story ? `Explore ${story.summary}` : undefined) : undefined,
        timeboxMin: type === 'exploratory' && Number(timebox) > 0 ? Number(timebox) : undefined,
        storyKey: story?.key,
        storyUrl: story?.url,
        storySummary: story?.summary,
        environment: environment || undefined,
        build: build || undefined,
        metadata: Object.fromEntries(meta.filter(([k]) => k.trim())),
        startUrl: mode === 'screen' ? 'screen://primary' : normalizedUrl,
      })
      onOpenChange(false)
      setTitle('')
      setCharter('')
      setStory(null)
      navigate(`/session/${session.id}`)
    } catch (err) {
      toast.error('Could not start the session', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return null
  const busyRecording = recorder.status !== 'idle'

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New session"
      description={mode === 'screen' ? 'Tracewise records the whole screen, your clicks and typing, and reads on-screen text.' : 'Tracewise opens a browser window and records everything you do in it.'}
      className="w-[min(640px,calc(100vw-48px))]"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void start()} loading={busy} disabled={!validUrl || busyRecording}>
            <Play className="fill-current" />
            Start recording
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        {busyRecording && <p className="rounded-md bg-warn/12 px-3 py-2 text-[12.5px] text-warn">A session is already recording. Stop it before starting another.</p>}

        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Session type">
          {TYPES.map(({ id, label, hint, icon: Icon }) => (
            <button
              type="button"
              role="radio"
              aria-checked={type === id}
              key={id}
              onClick={() => setType(id)}
              className={cn('flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors', type === id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover')}
            >
              <Icon className={cn('size-4', type === id ? 'text-accent' : 'text-muted')} />
              <span className="text-[13px] font-medium">{label}</span>
              <span className="text-[11.5px] text-muted">{hint}</span>
            </button>
          ))}
        </div>

        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Capture mode</div>
          <div className="flex rounded-md border border-line p-0.5" role="radiogroup" aria-label="Capture mode">
            {MODES.map(({ id, label, hint, icon: Icon }) => (
              <button
                type="button"
                key={id}
                role="radio"
                aria-checked={mode === id}
                title={hint}
                disabled={id === 'screen' && !screenOk}
                onClick={() => setMode(id)}
                className={cn('flex h-8 flex-1 items-center justify-center gap-1.5 rounded-sm text-[12.5px] disabled:opacity-50', mode === id ? 'bg-active font-medium' : 'text-muted hover:text-fg')}
              >
                <Icon className="size-3.5" /> {label}
                {id === 'screen' && <EditionBadge feature="screenMode" className="ml-1" />}
              </button>
            ))}
          </div>
        </div>

        {mode !== 'screen' && (
          <Field label="Start URL" htmlFor="ns-url" hint={!url ? <button type="button" className="text-accent hover:underline" onClick={() => setUrl(DEMO_URL)}>Try it on the Sauce Labs demo shop</button> : undefined}>
            <Input id="ns-url" autoFocus placeholder="https://staging.example.com" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
        )}

        <Field label="Session name" htmlFor="ns-title">
          <Input id="ns-title" placeholder="e.g. Checkout with saved card" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>

        {jira && (
          <Field label="Story or test case" htmlFor="ns-story" hint="Links the session to Jira for coverage reports.">
            {story ? (
              <div className="flex items-center gap-2 rounded-md border border-line bg-elev px-2.5 py-1.5 text-[13px]">
                <span className="font-mono text-[12px] text-accent">{story.key}</span>
                <span className="flex-1 truncate">{story.summary}</span>
                <button type="button" aria-label="Remove story" onClick={() => setStory(null)} className="text-subtle hover:text-fg">
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
                <Input id="ns-story" className="pl-8" placeholder="Search by key, text or JQL" value={storyQuery} onChange={(e) => setStoryQuery(e.target.value)} />
                {storyResults.length > 0 && (
                  <div className="absolute inset-x-0 top-9 z-10 max-h-56 overflow-y-auto rounded-md border border-line bg-panel shadow-lg">
                    {storyResults.map((r) => (
                      <button
                        type="button"
                        key={r.key}
                        onClick={() => {
                          setStory(r)
                          setStoryQuery('')
                          setStoryResults([])
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] hover:bg-hover"
                      >
                        <span className="font-mono text-[11.5px] text-accent">{r.key}</span>
                        <span className="flex-1 truncate">{r.summary}</span>
                        <span className="text-[11px] text-subtle">{r.type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Field>
        )}

        {type === 'exploratory' && (
          <div className="grid grid-cols-[1fr_120px] gap-3">
            <Field label="Charter" htmlFor="ns-charter" hint="Explore <target> with <resources> to discover <information>.">
              <Textarea id="ns-charter" rows={2} value={charter} onChange={(e) => setCharter(e.target.value)} />
            </Field>
            <Field label="Time box (min)" htmlFor="ns-timebox">
              <Input id="ns-timebox" type="number" min={0} value={timebox} onChange={(e) => setTimebox(e.target.value)} />
            </Field>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Project" htmlFor="ns-project">
            <Select id="ns-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          {mode === 'browser' ? (
            <Field label="Browser" htmlFor="ns-browser">
              <Select id="ns-browser" value={settings.capture.browser} onChange={(e) => void update({ capture: { browser: e.target.value as BrowserChannel } })}>
                <option value="chrome">Google Chrome</option>
                <option value="msedge">Microsoft Edge</option>
                <option value="chromium">Chromium (Playwright)</option>
              </Select>
            </Field>
          ) : (
            <div />
          )}
          <Field label="Environment" htmlFor="ns-env">
            {project?.environments.length ? (
              <Select
                id="ns-env"
                value={environment}
                onChange={(e) => {
                  setEnvironment(e.target.value)
                  const env = project.environments.find((x) => x.name === e.target.value)
                  if (env) setUrl(env.baseUrl)
                }}
              >
                {project.environments.map((env) => (
                  <option key={env.name}>{env.name}</option>
                ))}
              </Select>
            ) : (
              <Input id="ns-env" placeholder="staging" value={environment} onChange={(e) => setEnvironment(e.target.value)} />
            )}
          </Field>
          <Field label="Build or version" htmlFor="ns-build">
            <Input id="ns-build" placeholder="2.14.0" value={build} onChange={(e) => setBuild(e.target.value)} />
          </Field>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-muted">Custom metadata</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMeta([...meta, ['', '']])}>
              <Plus /> Add field
            </Button>
          </div>
          {meta.length === 0 && <p className="text-[11.5px] text-subtle">App version, tenant, feature flags… Used in reports and defect templates as {'{metadata.KEY}'}.</p>}
          <div className="flex flex-col gap-1.5">
            {meta.map(([k, v], i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label="Key" placeholder="tenant" value={k} onChange={(e) => setMeta(meta.map((m, j) => (j === i ? [e.target.value, m[1]] : m)))} className="w-40" />
                <Input aria-label="Value" placeholder="acme-eu" value={v} onChange={(e) => setMeta(meta.map((m, j) => (j === i ? [m[0], e.target.value] : m)))} />
                <Button type="button" size="icon" variant="ghost" aria-label="Remove field" onClick={() => setMeta(meta.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              </div>
            ))}
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
