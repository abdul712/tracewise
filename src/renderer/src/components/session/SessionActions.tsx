import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { DropdownMenu } from 'radix-ui'
import { BookOpenText, Bug, ChevronDown, Code2, Download, FileDown, FileSpreadsheet, FileText, Globe2, Languages, Link2, Mail, MoreHorizontal, Network, Share2, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react'
import type { ExportFormat, SessionBundle } from '@shared/api'
import { INTEGRATIONS, TESTMGMT_IDS } from '@shared/integrations'
import type { DocsKind, TestMgmtKind } from '@shared/types'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { Button, Dialog, Field, Input, Select } from '../ui'

const item = 'flex h-8 cursor-default items-center gap-2 rounded-sm px-2 text-[13px] outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-45 [&_svg]:size-4 [&_svg]:text-muted'
const content = 'z-50 min-w-56 rounded-md border border-line bg-panel p-1 shadow-lg'

const LANGUAGES = ['Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Dutch', 'Japanese', 'Chinese (Simplified)', 'Korean', 'Arabic', 'Hindi', 'Urdu']

export function SessionActions({ bundle, onDefect, onDeleted, onChanged }: { bundle: SessionBundle; onDefect(): void; onDeleted(): void; onChanged(): void }) {
  const { settings } = useStore()
  const exportAll = useFeature('exportAll')
  const [busy, setBusy] = useState<string | null>(null)
  const [exporters, setExporters] = useState<{ key: string; name: string; extension: string }[]>([])
  const [dialog, setDialog] = useState<null | 'translate' | 'email' | 'testmgmt' | 'share'>(null)
  const id = bundle.session.id
  const connected = (key: string) => settings?.integrations[key as 'jira']?.enabled
  const docs = (['confluence', 'notion', 'sharepoint'] as DocsKind[]).filter(connected)
  const tms = (TESTMGMT_IDS as TestMgmtKind[]).filter(connected)

  useEffect(() => {
    void api.artifacts.exporters().then(setExporters)
  }, [])

  const run = async (key: string, fn: () => Promise<string | null | void>, success: string) => {
    setBusy(key)
    try {
      const out = await fn()
      if (out !== null) toast.success(success, { description: typeof out === 'string' ? out : undefined })
      onChanged()
    } catch (err) {
      toast.error('That did not work', { description: errorMessage(err) })
    } finally {
      setBusy(null)
    }
  }
  const exp = (f: ExportFormat) => run('report', () => api.artifacts.exportReport(id, f), `${f.toUpperCase()} report saved`)

  return (
    <>
      <Button size="sm" onClick={onDefect}>
        <Bug /> Draft defect
      </Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button size="sm" variant="primary" loading={busy === 'report'}>
            <FileDown /> Export <ChevronDown className="-mr-1 opacity-70" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={content}>
            <DropdownMenu.Label className="px-2 py-1 text-[11px] font-semibold text-subtle uppercase">Execution report</DropdownMenu.Label>
            <DropdownMenu.Item className={item} onSelect={() => void exp('pdf')}>
              <FileText /> PDF
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => void exp('html')}>
              <Code2 /> HTML
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} disabled={!exportAll} onSelect={() => void exp('docx')}>
              <FileText /> Word {!exportAll && <span className="ml-auto text-[10px] text-accent">PRO</span>}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} disabled={!exportAll} onSelect={() => void exp('xlsx')}>
              <FileSpreadsheet /> Excel {!exportAll && <span className="ml-auto text-[10px] text-accent">PRO</span>}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} disabled={!exportAll} onSelect={() => void exp('csv')}>
              <FileSpreadsheet /> CSV {!exportAll && <span className="ml-auto text-[10px] text-accent">PRO</span>}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => setDialog('translate')}>
              <Languages /> Translated report…
            </DropdownMenu.Item>
            {exporters.map((e) => (
              <DropdownMenu.Item key={e.key} className={item} onSelect={() => void run('report', () => api.artifacts.exportPlugin(id, e.key), `${e.name} saved`)}>
                <Download /> {e.name}
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item className={item} onSelect={() => setDialog('email')}>
              <Mail /> Email report…
            </DropdownMenu.Item>
            {docs.map((d) => (
              <DropdownMenu.Item key={d} className={item} onSelect={() => void run('report', () => api.artifacts.publish(id, d), 'Published')}>
                <BookOpenText /> Publish to {INTEGRATIONS.find((i) => i.id === d)!.name}
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Item className={item} disabled={!tms.length} onSelect={() => setDialog('testmgmt')}>
              <Upload /> Push to test management…
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => setDialog('share')}>
              <Share2 /> Share link…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button size="icon" variant="ghost" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className={content}>
            <DropdownMenu.Item className={item} onSelect={() => void run('ai', () => api.artifacts.summarize(id).then(() => undefined), 'Summary written')}>
              <Sparkles /> Write stakeholder summary
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} onSelect={() => void run('ai', () => api.ai.cleanSteps(id).then((n) => void toast.message(`${n} steps rewritten`)), 'Steps rewritten')}>
              <Wand2 /> Rewrite steps with AI
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item className={item} disabled={!bundle.session.harMediaId} onSelect={() => void run('har', () => api.artifacts.exportMedia(id, 'har'), 'HAR saved (redacted)')}>
              <Network /> Export network log (HAR)
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} disabled={!bundle.session.traceMediaId} onSelect={() => void run('trace', () => api.artifacts.exportMedia(id, 'trace'), 'Trace saved. Open it with npx playwright show-trace.')}>
              <Download /> Export Playwright trace
            </DropdownMenu.Item>
            <DropdownMenu.Item className={item} disabled={!bundle.session.videoMediaId} onSelect={() => void run('video', () => api.artifacts.exportMedia(id, 'video'), 'Video saved')}>
              <Download /> Export video
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item
              className={cn(item, 'text-fail [&_svg]:text-fail')}
              onSelect={() => {
                if (!window.confirm('Delete this session and all its screenshots and video? This cannot be undone.')) return
                void api.sessions.remove(id).then(onDeleted, (err) => toast.error('Could not delete', { description: errorMessage(err) }))
              }}
            >
              <Trash2 /> Delete session
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <TranslateDialog open={dialog === 'translate'} onOpenChange={(v) => setDialog(v ? 'translate' : null)} sessionId={id} />
      <EmailDialog open={dialog === 'email'} onOpenChange={(v) => setDialog(v ? 'email' : null)} sessionId={id} defaultTo={settings?.integrations.email?.values.to ?? ''} />
      <TestMgmtDialog open={dialog === 'testmgmt'} onOpenChange={(v) => setDialog(v ? 'testmgmt' : null)} sessionId={id} kinds={tms} />
      <ShareDialog open={dialog === 'share'} onOpenChange={(v) => setDialog(v ? 'share' : null)} bundle={bundle} onChanged={onChanged} />
    </>
  )
}

function TranslateDialog({ open, onOpenChange, sessionId }: { open: boolean; onOpenChange(v: boolean): void; sessionId: string }) {
  const [language, setLanguage] = useState('Spanish')
  const [format, setFormat] = useState<ExportFormat>('pdf')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Translated report"
      description="AI rewrites steps, test cases, defects and the summary. Product names, URLs and code stay unchanged."
      footer={
        <Button
          variant="primary"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const p = await api.artifacts.exportReport(sessionId, format, language)
              if (p) toast.success(`${language} report saved`, { description: p })
              onOpenChange(false)
            } catch (err) {
              toast.error('Translation failed', { description: errorMessage(err) })
            } finally {
              setBusy(false)
            }
          }}
        >
          <Languages /> Translate and save
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Language" htmlFor="tr-lang">
          <Input id="tr-lang" list="tr-langs" value={language} onChange={(e) => setLanguage(e.target.value)} />
          <datalist id="tr-langs">
            {LANGUAGES.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </Field>
        <Field label="Format" htmlFor="tr-format">
          <Select id="tr-format" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
            <option value="pdf">PDF</option>
            <option value="html">HTML</option>
            <option value="docx">Word</option>
          </Select>
        </Field>
      </div>
    </Dialog>
  )
}

function EmailDialog({ open, onOpenChange, sessionId, defaultTo }: { open: boolean; onOpenChange(v: boolean): void; sessionId: string; defaultTo: string }) {
  const [to, setTo] = useState(defaultTo)
  const [busy, setBusy] = useState(false)
  useEffect(() => setTo(defaultTo), [defaultTo])
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Email this session"
      description="Sends the PDF execution report through your SMTP server."
      footer={
        <Button
          variant="primary"
          loading={busy}
          disabled={!to.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              await api.artifacts.email(sessionId, to)
              toast.success('Report emailed')
              onOpenChange(false)
            } catch (err) {
              toast.error('Email failed', { description: errorMessage(err) })
            } finally {
              setBusy(false)
            }
          }}
        >
          <Mail /> Send
        </Button>
      }
    >
      <Field label="To" htmlFor="em-to" hint="Comma-separated addresses. Connect Email (SMTP) in Settings → Integrations first.">
        <Input id="em-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="team@acme.com" />
      </Field>
    </Dialog>
  )
}

function TestMgmtDialog({ open, onOpenChange, sessionId, kinds }: { open: boolean; onOpenChange(v: boolean): void; sessionId: string; kinds: TestMgmtKind[] }) {
  const [kind, setKind] = useState<TestMgmtKind | ''>('')
  const [projects, setProjects] = useState<{ key: string; name: string }[]>([])
  const [project, setProject] = useState('')
  const [folder, setFolder] = useState('Tracewise')
  const [plan, setPlan] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open && !kind && kinds[0]) setKind(kinds[0])
  }, [open, kinds, kind])
  useEffect(() => {
    if (!kind) return
    setProjects([])
    api.artifacts.testManagementProjects(kind).then((p) => {
      setProjects(p)
      setProject(p[0]?.key ?? '')
    }, () => setProjects([]))
  }, [kind])
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Push to test management"
      description="Creates test cases from this session and records a run with pass or fail per case."
      footer={
        <Button
          variant="primary"
          loading={busy}
          disabled={!kind || !project}
          onClick={async () => {
            setBusy(true)
            try {
              const r = await api.artifacts.pushTestManagement(sessionId, kind as TestMgmtKind, project, folder, plan || undefined)
              toast.success(r.summary, { action: r.url ? { label: 'Open', onClick: () => void api.app.openExternal(r.url!) } : undefined })
              for (const w of r.warnings) toast.warning(w)
              onOpenChange(false)
            } catch (err) {
              toast.error('Push failed', { description: errorMessage(err) })
            } finally {
              setBusy(false)
            }
          }}
        >
          <Upload /> Push
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Tool" htmlFor="tm-kind">
          <Select id="tm-kind" value={kind} onChange={(e) => setKind(e.target.value as TestMgmtKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {INTEGRATIONS.find((i) => i.id === k)!.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project" htmlFor="tm-project">
          {projects.length ? (
            <Select id="tm-project" value={project} onChange={(e) => setProject(e.target.value)}>
              {projects.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </Select>
          ) : (
            <Input id="tm-project" value={project} onChange={(e) => setProject(e.target.value)} placeholder="Project key or id" />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Folder or section" htmlFor="tm-folder">
            <Input id="tm-folder" value={folder} onChange={(e) => setFolder(e.target.value)} />
          </Field>
          {kind === 'xray' && (
            <Field label="Test plan key (optional)" htmlFor="tm-plan">
              <Input id="tm-plan" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="QA-120" />
            </Field>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function ShareDialog({ open, onOpenChange, bundle, onChanged }: { open: boolean; onOpenChange(v: boolean): void; bundle: SessionBundle; onChanged(): void }) {
  const { settings } = useStore()
  const sharing = useFeature('sharing')
  const [isPublic, setPublic] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = bundle.session.sharedUrl
  const signedIn = Boolean(settings?.team.user)
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Share session" description="Upload a redacted copy to your team server. Teammates can view it and comment on steps for the debrief.">
      {!sharing ? (
        <p className="text-[13px] text-muted">Session sharing is part of Tracewise Team.</p>
      ) : !signedIn ? (
        <p className="text-[13px] text-muted">Sign in to your team in Settings → Team to share sessions.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {url && (
            <div className="flex items-center gap-2 rounded-md border border-line bg-elev px-3 py-2 text-[12.5px]">
              <Link2 className="size-4 text-accent" />
              <span className="flex-1 truncate font-mono selectable">{url}</span>
              <Button size="sm" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success('Link copied'))}>
                Copy
              </Button>
            </div>
          )}
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} className="accent-[var(--accent)]" />
            <Globe2 className="size-4 text-muted" /> Anyone with the link can view (no sign-in)
          </label>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const link = await api.team.share(bundle.session.id, isPublic)
                await navigator.clipboard.writeText(link)
                toast.success('Shared. Link copied.')
                onChanged()
              } catch (err) {
                toast.error('Sharing failed', { description: errorMessage(err) })
              } finally {
                setBusy(false)
              }
            }}
          >
            <Share2 /> {url ? 'Update shared copy' : 'Create share link'}
          </Button>
        </div>
      )}
    </Dialog>
  )
}

