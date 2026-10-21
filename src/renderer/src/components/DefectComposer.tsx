import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Activity, Check, Copy, ExternalLink, FileJson, Film, PenLine, Send, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import type { SessionBundle, TrackerMeta } from '@shared/api'
import { defectToMarkdown } from '@shared/defect'
import { INTEGRATIONS, TRACKER_IDS } from '@shared/integrations'
import type { Defect, DefectDraft, DuplicateCandidate, MediaItem, Severity, TrackerKind } from '@shared/types'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { EditionBadge } from './Gate'
import { cn, errorMessage } from '@/lib/utils'
import { Annotator } from './Annotator'
import { Badge, Button, Dialog, Field, Input, Select, Spinner, Textarea } from './ui'

const SEVERITIES: Severity[] = ['blocker', 'critical', 'major', 'minor', 'trivial']
const TRACKER_LABEL = Object.fromEntries(INTEGRATIONS.map((i) => [i.id, i.id === 'github' ? 'GitHub Issues' : i.name])) as Record<TrackerKind, string>

export function DefectComposer({
  open,
  onOpenChange,
  bundle,
  stepId,
  existing,
  onChanged,
}: {
  open: boolean
  onOpenChange(v: boolean): void
  bundle: SessionBundle
  stepId: string | null
  existing?: Defect | null
  onChanged(): void
}) {
  const { settings } = useStore()
  const [draft, setDraft] = useState<DefectDraft | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [usedAi, setUsedAi] = useState(false)
  const [warning, setWarning] = useState<string | undefined>()
  const [attachments, setAttachments] = useState<string[]>([])
  const [extraMedia, setExtraMedia] = useState<MediaItem[]>([])
  const [annotating, setAnnotating] = useState<string | null>(null)
  const [tracker, setTracker] = useState<TrackerKind | ''>('')
  const [meta, setMeta] = useState<TrackerMeta | null>(null)
  const [project, setProject] = useState('')
  const [issueType, setIssueType] = useState('Bug')
  const [saving, setSaving] = useState(false)
  const [filing, setFiling] = useState(false)
  const [defect, setDefect] = useState<Defect | null>(null)

  const trackers = useMemo(
    () => (TRACKER_IDS as TrackerKind[]).filter((k) => settings?.integrations[k]?.enabled && settings.integrations[k]?.hasSecret).map((kind) => ({ kind })),
    [settings],
  )
  const dupOk = useFeature('duplicates')
  const [dups, setDups] = useState<DuplicateCandidate[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [priority, setPriority] = useState('')
  const [components, setComponents] = useState('')
  const [assignee, setAssignee] = useState('')
  const [labels, setLabels] = useState('')
  const clips = bundle.media.filter((m) => m.kind === 'clip')

  async function checkDuplicates() {
    if (!draft || !tracker) return
    setChecking(true)
    try {
      setDups(await api.artifacts.duplicates(draft.title, tracker, { projectKey: project, target: project }))
    } catch (err) {
      toast.error('Duplicate check failed', { description: errorMessage(err) })
    } finally {
      setChecking(false)
    }
  }

  // Check automatically once the draft and tracker are ready.
  useEffect(() => {
    setDups(null)
    if (open && dupOk && draft && tracker && project && !existing) void checkDuplicates()
  }, [open, tracker, project, Boolean(draft)]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = bundle.steps.find((s) => s.id === (stepId ?? existing?.stepId)) ?? null
  const screenshots = useMemo(() => {
    const shots = bundle.steps.filter((s) => s.screenshotId).map((s) => ({ id: s.screenshotId!, label: `Step ${s.index + 1}`, step: s }))
    const annotated = [...bundle.media.filter((m) => m.kind === 'annotated'), ...extraMedia].map((m) => ({ id: m.id, label: 'Annotated', step: undefined }))
    return [...annotated, ...shots]
  }, [bundle, extraMedia])

  useEffect(() => {
    if (!open) return
    setWarning(undefined)
    setExtraMedia([])
    if (existing) {
      setDefect(existing)
      setDraft(existing)
      setAttachments(existing.attachmentIds)
      setUsedAi(false)
      return
    }
    setDefect(null)
    setDraft(null)
    setDrafting(true)
    const initial = step?.screenshotId ? [step.screenshotId] : []
    setAttachments(initial)
    void api.artifacts
      .draftDefect(bundle.session.id, stepId)
      .then((res) => {
        setDraft(res.draft)
        setUsedAi(res.usedAi)
        setWarning(res.warning)
      })
      .catch((err) => toast.error('Could not draft the defect', { description: errorMessage(err) }))
      .finally(() => setDrafting(false))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && !tracker && trackers[0]) setTracker(trackers[0].kind)
  }, [open, trackers, tracker])

  useEffect(() => {
    setMeta(null)
    if (!tracker) return
    void api.trackers
      .meta(tracker)
      .then((m) => {
        setMeta(m)
        if (m.projects[0] && !project) setProject(m.projects[0].key)
      })
      .catch((err) => toast.error(`Could not load ${TRACKER_LABEL[tracker]} projects`, { description: errorMessage(err) }))
  }, [tracker]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tracker !== 'jira' || !project) return
    void api.trackers.meta('jira', project).then((m) => {
      setMeta((prev) => ({ projects: prev?.projects ?? m.projects, issueTypes: m.issueTypes }))
      if (m.issueTypes.length && !m.issueTypes.some((t) => t.name === issueType)) setIssueType(m.issueTypes.find((t) => /bug/i.test(t.name))?.name ?? m.issueTypes[0].name)
    })
  }, [tracker, project]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof DefectDraft>(k: K, v: DefectDraft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d))

  async function save(): Promise<Defect | null> {
    if (!draft) return null
    setSaving(true)
    try {
      const saved = await api.artifacts.saveDefect({
        ...draft,
        id: defect?.id ?? '',
        sessionId: bundle.session.id,
        stepId: step?.id,
        attachmentIds: attachments,
        status: defect?.status ?? 'draft',
        tracker: defect?.tracker,
        trackerKey: defect?.trackerKey,
        trackerUrl: defect?.trackerUrl,
        createdAt: defect?.createdAt ?? 0,
      })
      setDefect(saved)
      onChanged()
      return saved
    } catch (err) {
      toast.error('Could not save', { description: errorMessage(err) })
      return null
    } finally {
      setSaving(false)
    }
  }

  async function file() {
    if (!tracker) return
    const saved = await save()
    if (!saved) return
    setFiling(true)
    try {
      const split = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean)
      const res = await api.trackers.file(saved.id, tracker, {
        projectKey: project,
        issueType,
        target: project,
        labels: split(labels),
        priority: priority || undefined,
        components: split(components),
        assignee: assignee || undefined,
      })
      toast.success(`Filed ${res.key}`, {
        description: `${res.attachmentsUploaded} attachment(s) uploaded`,
        action: { label: 'Open', onClick: () => void api.app.openExternal(res.url) },
      })
      for (const w of res.warnings) toast.warning(w)
      onChanged()
      onOpenChange(false)
    } catch (err) {
      toast.error('Filing failed', { description: errorMessage(err) })
    } finally {
      setFiling(false)
    }
  }

  const toggle = (id: string) => setAttachments((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={
          <span className="flex items-center gap-2">
            {existing ? 'Defect' : 'New defect'}
            {usedAi && (
              <Badge tone="accent">
                <Sparkles className="size-3" /> AI draft
              </Badge>
            )}
            {defect?.status === 'filed' && <Badge tone="pass">Filed {defect.trackerKey}</Badge>}
          </span>
        }
        description={step ? `From step ${step.index + 1}: ${step.description}` : bundle.session.title}
        className="w-[min(1120px,calc(100vw-48px))]"
        footer={
          <div className="flex w-full items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => draft && void navigator.clipboard.writeText(`# ${draft.title}\n\n${defectToMarkdown(draft)}`).then(() => toast.success('Copied as Markdown'))} disabled={!draft}>
              Copy Markdown
            </Button>
            <div className="flex-1" />
            {defect?.trackerUrl && (
              <Button variant="ghost" onClick={() => void api.app.openExternal(defect.trackerUrl!)}>
                <ExternalLink /> Open {defect.trackerKey}
              </Button>
            )}
            <Button onClick={() => void save().then((d) => d && toast.success('Draft saved'))} loading={saving} disabled={!draft}>
              Save draft
            </Button>
            <Button variant="primary" onClick={() => void file()} loading={filing} disabled={!draft || !tracker || !project}>
              <Send /> File to {tracker ? TRACKER_LABEL[tracker] : 'tracker'}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-[1fr_360px] gap-6">
          <div className="flex min-w-0 flex-col gap-3.5">
            {warning && <p className="rounded-md bg-warn/10 px-3 py-2 text-[12px] text-warn">{warning}</p>}
            {drafting || !draft ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2 text-[13px] text-muted">
                  <Spinner /> Writing the defect from your session…
                </div>
                {[60, 100, 85, 100, 70].map((w, i) => (
                  <motion.div key={i} className="h-8 rounded-md bg-hover" style={{ width: `${w}%` }} animate={{ opacity: [0.5, 1, 0.5] }} transition={{ repeat: Infinity, duration: 1.4, delay: i * 0.1 }} />
                ))}
              </div>
            ) : (
              <>
                <Field label="Title" htmlFor="d-title">
                  <Input id="d-title" value={draft.title} onChange={(e) => set('title', e.target.value)} className="h-9 text-[14px] font-medium" />
                </Field>
                <Field label="Summary" htmlFor="d-summary">
                  <Textarea id="d-summary" rows={2} value={draft.summary} onChange={(e) => set('summary', e.target.value)} />
                </Field>
                <Field label="Steps to reproduce" htmlFor="d-steps" hint="One step per line">
                  <Textarea
                    id="d-steps"
                    rows={Math.min(10, Math.max(4, draft.stepsToReproduce.length + 1))}
                    value={draft.stepsToReproduce.join('\n')}
                    onChange={(e) => set('stepsToReproduce', e.target.value.split('\n'))}
                    className="font-mono text-[12.5px]"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Expected" htmlFor="d-exp">
                    <Textarea id="d-exp" rows={3} value={draft.expected} onChange={(e) => set('expected', e.target.value)} />
                  </Field>
                  <Field label="Actual" htmlFor="d-act">
                    <Textarea id="d-act" rows={3} value={draft.actual} onChange={(e) => set('actual', e.target.value)} />
                  </Field>
                </div>
                <div className="grid grid-cols-[160px_1fr] gap-3">
                  <Field label="Severity" htmlFor="d-sev">
                    <Select id="d-sev" value={draft.severity} onChange={(e) => set('severity', e.target.value as Severity)} className="capitalize">
                      {SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                          {s.charAt(0).toUpperCase() + s.slice(1)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Environment" htmlFor="d-env">
                    <Input id="d-env" value={draft.environment} onChange={(e) => set('environment', e.target.value)} />
                  </Field>
                </div>
                {draft.rootCauseHint !== undefined && (
                  <Field label="Possible cause" htmlFor="d-rc" hint="Suggested from console and network evidence">
                    <Textarea id="d-rc" rows={2} value={draft.rootCauseHint} onChange={(e) => set('rootCauseHint', e.target.value)} />
                  </Field>
                )}
                {draft.observability?.length ? (
                  <div>
                    <div className="mb-1.5 text-[12px] font-medium text-muted">Backend traces near the failure</div>
                    <div className="flex flex-col gap-1">
                      {draft.observability.map((o) => (
                        <button key={o.url} onClick={() => void api.app.openExternal(o.url)} className="flex items-center gap-1.5 text-left text-[12.5px] text-accent hover:underline">
                          <Activity className="size-3.5" /> {o.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-medium text-muted">Evidence</span>
                <span className="text-[11.5px] text-subtle">{attachments.length} selected</span>
              </div>
              <div className="grid max-h-[340px] grid-cols-2 gap-2 overflow-y-auto pr-1">
                {screenshots.map((s) => {
                  const on = attachments.includes(s.id)
                  return (
                    <div key={s.id} className={cn('group relative overflow-hidden rounded-md border-2 transition-colors', on ? 'border-accent' : 'border-transparent')}>
                      <button onClick={() => toggle(s.id)} aria-pressed={on} aria-label={`Attach ${s.label}`} className="block w-full">
                        <img src={api.media.url(s.id)} alt="" className="aspect-video w-full rounded-[4px] bg-hover object-cover object-top" />
                      </button>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-1.5 pt-4 pb-1 text-[10.5px] font-medium text-white">
                        {s.label}
                        {on && <Check className="size-3.5" />}
                      </div>
                      <button
                        onClick={() => setAnnotating(s.id)}
                        className="absolute top-1 right-1 grid size-6 place-items-center rounded-sm bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                        aria-label="Annotate"
                      >
                        <PenLine className="size-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
              {clips.length > 0 && (
                <div className="mt-2 flex flex-col gap-1">
                  {clips.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-[12.5px] text-muted">
                      <input type="checkbox" checked={attachments.includes(c.id)} onChange={() => toggle(c.id)} className="accent-[var(--accent)]" />
                      <Film className="size-4" /> {c.label ?? 'Instant replay'} ({Math.round((c.durationMs ?? 0) / 1000)} s video)
                    </label>
                  ))}
                </div>
              )}
              {bundle.session.harMediaId && (
                <label className="mt-2 flex items-center gap-2 text-[12.5px] text-muted">
                  <input type="checkbox" checked={attachments.includes(bundle.session.harMediaId)} onChange={() => toggle(bundle.session.harMediaId!)} className="accent-[var(--accent)]" />
                  <FileJson className="size-4" /> Attach network log (HAR, redacted)
                </label>
              )}
            </div>

            {tracker && draft && !existing && (
              <div className="rounded-md border border-line p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                    <Copy className="size-3.5" /> Possible duplicates
                  </span>
                  {dupOk ? (
                    <Button size="sm" variant="ghost" loading={checking} onClick={() => void checkDuplicates()}>
                      Check again
                    </Button>
                  ) : (
                    <EditionBadge feature="duplicates" />
                  )}
                </div>
                {!dupOk ? (
                  <p className="text-[11.5px] text-subtle">Pro checks your tracker for open issues like this one before you file.</p>
                ) : checking && !dups ? (
                  <p className="text-[12px] text-muted">Searching open issues…</p>
                ) : dups && dups.length === 0 ? (
                  <p className="text-[12px] text-pass">No similar open issues found.</p>
                ) : (
                  dups?.map((d) => (
                    <button key={d.key} onClick={() => void api.app.openExternal(d.url)} className="flex w-full items-start gap-2 rounded-sm px-1 py-1.5 text-left hover:bg-hover">
                      <span className={cn('mt-0.5 rounded-sm px-1 text-[10.5px] font-semibold tabular-nums', d.score > 0.5 ? 'bg-fail/12 text-fail' : 'bg-warn/12 text-warn')}>{Math.round(d.score * 100)}%</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px]">{d.title}</span>
                        <span className="text-[11px] text-subtle">
                          {d.key} · {d.status}
                        </span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            <div className="flex flex-col gap-3 rounded-md border border-line bg-elev p-3">
              {trackers.length === 0 ? (
                <p className="text-[12.5px] leading-relaxed text-muted">
                  Connect a tracker (Jira, GitHub, GitLab, Linear, Azure DevOps…) in{' '}
                  <a href="#/settings/integrations" className="text-accent hover:underline" onClick={() => onOpenChange(false)}>
                    Settings → Integrations
                  </a>{' '}
                  to file with one click.
                </p>
              ) : (
                <>
                  <Field label="Tracker" htmlFor="d-tracker">
                    <Select id="d-tracker" value={tracker} onChange={(e) => setTracker(e.target.value as TrackerKind)}>
                      {trackers.map((t) => (
                        <option key={t.kind} value={t.kind}>
                          {TRACKER_LABEL[t.kind]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={tracker === 'github' ? 'Repository' : tracker === 'linear' ? 'Team' : 'Project'} htmlFor="d-project">
                    <Select id="d-project" value={project} onChange={(e) => setProject(e.target.value)} disabled={!meta}>
                      {!meta && <option>Loading…</option>}
                      {meta?.projects.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {tracker === 'jira' && (
                    <Field label="Issue type" htmlFor="d-type">
                      <Select id="d-type" value={issueType} onChange={(e) => setIssueType(e.target.value)}>
                        {(meta?.issueTypes.length ? meta.issueTypes : [{ id: 'bug', name: 'Bug' }]).map((t) => (
                          <option key={t.id}>{t.name}</option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <details className="text-[12.5px]">
                    <summary className="cursor-pointer text-muted">More fields</summary>
                    <div className="mt-2 flex flex-col gap-2">
                      <Field label="Priority" htmlFor="d-priority" hint="Empty uses the template's severity mapping">
                        <Input id="d-priority" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="High" />
                      </Field>
                      <Field label="Labels" htmlFor="d-labels">
                        <Input id="d-labels" value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="regression, checkout" />
                      </Field>
                      {(tracker === 'jira' || tracker === 'azuredevops') && (
                        <Field label="Components" htmlFor="d-components">
                          <Input id="d-components" value={components} onChange={(e) => setComponents(e.target.value)} placeholder="Web, Payments" />
                        </Field>
                      )}
                      <Field label="Assignee" htmlFor="d-assignee" hint="Email or username">
                        <Input id="d-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} />
                      </Field>
                    </div>
                  </details>
                  <p className="text-[11.5px] text-subtle">Text and attachments are redacted before upload.</p>
                </>
              )}
            </div>
          </div>
        </div>
      </Dialog>
      <Annotator
        open={annotating !== null}
        onOpenChange={(v) => !v && setAnnotating(null)}
        mediaId={annotating}
        sessionId={bundle.session.id}
        stepId={step?.id}
        onSaved={(item) => {
          setExtraMedia((m) => [...m, item])
          setAttachments((a) => [...a.filter((x) => x !== annotating), item.id])
          toast.success('Annotated copy attached')
        }}
      />
    </>
  )
}
