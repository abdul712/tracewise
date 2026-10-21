import { useState } from 'react'
import { toast } from 'sonner'
import { ImagePlus, Plus, Trash2, X } from 'lucide-react'
import type { DefectTemplate, ReportBranding, Severity } from '@shared/types'
import { Gate } from '@/components/Gate'
import { Badge, Button, Card, Dialog, Field, Input, Switch } from '@/components/ui'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Row, Section } from './shared'

const SEVERITIES: Severity[] = ['blocker', 'critical', 'major', 'minor', 'trivial']
const SECTION_LABEL: Record<keyof DefectTemplate['sections'], string> = {
  summary: 'Summary',
  steps: 'Steps to reproduce',
  expected: 'Expected result',
  actual: 'Actual result',
  environment: 'Environment',
  rootCause: 'Possible cause',
  observability: 'Backend trace links',
}

function emptyTemplate(): DefectTemplate {
  return {
    id: crypto.randomUUID(),
    name: 'New template',
    titlePrefix: '',
    sections: { summary: true, steps: true, expected: true, actual: true, environment: true, rootCause: true, observability: true },
    customFields: [],
    priorityMap: { blocker: 'Highest', critical: 'High', major: 'Medium', minor: 'Low', trivial: 'Lowest' },
    labels: [],
  }
}

export function TemplatesSection() {
  const { settings, update, permissions } = useStore()
  const t = settings!.templates
  const [editing, setEditing] = useState<DefectTemplate | null>(null)
  const canEdit = permissions.editTemplates
  const saveTemplates = (defects: DefectTemplate[], defaultDefect = t.defaultDefect) => update({ templates: { ...t, defects, defaultDefect } })
  return (
    <Gate feature="templates" title="Templates are in Tracewise Team" body="Custom defect layouts, field mapping per project, and branded reports shared across your team.">
      <Section
        title="Defect templates"
        description="Choose sections, a title prefix, labels, severity-to-priority mapping and custom tracker fields. Assign a template per project in Settings → Projects."
        action={
          <Button size="sm" variant="primary" disabled={!canEdit} onClick={() => setEditing(emptyTemplate())}>
            <Plus /> New template
          </Button>
        }
      >
        <Card className="divide-y divide-line">
          {t.defects.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No templates. Defects use the built-in layout.</p>}
          {t.defects.map((d) => (
            <div key={d.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {d.name}
                  {t.defaultDefect === d.id && <Badge tone="accent">Default</Badge>}
                </div>
                <div className="truncate text-[12px] text-muted">
                  {d.titlePrefix && `Prefix "${d.titlePrefix}" · `}
                  {d.customFields.length} custom field{d.customFields.length === 1 ? '' : 's'}
                  {d.labels.length ? ` · labels ${d.labels.join(', ')}` : ''}
                </div>
              </div>
              {t.defaultDefect !== d.id && (
                <Button size="sm" variant="ghost" disabled={!canEdit} onClick={() => void saveTemplates(t.defects, d.id)}>
                  Make default
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={!canEdit} onClick={() => setEditing(d)}>
                Edit
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Delete ${d.name}`} disabled={!canEdit} onClick={() => void saveTemplates(t.defects.filter((x) => x.id !== d.id), t.defaultDefect === d.id ? null : t.defaultDefect)}>
                <Trash2 />
              </Button>
            </div>
          ))}
        </Card>
      </Section>
      <BrandingSection />
      {editing && (
        <TemplateDialog
          template={editing}
          onClose={() => setEditing(null)}
          onSave={(tpl) => {
            const exists = t.defects.some((x) => x.id === tpl.id)
            void saveTemplates(exists ? t.defects.map((x) => (x.id === tpl.id ? tpl : x)) : [...t.defects, tpl], t.defaultDefect ?? tpl.id).then(() => toast.success('Template saved'))
            setEditing(null)
          }}
        />
      )}
    </Gate>
  )
}

function TemplateDialog({ template, onClose, onSave }: { template: DefectTemplate; onClose(): void; onSave(t: DefectTemplate): void }) {
  const [t, setT] = useState(template)
  const [labels, setLabels] = useState(template.labels.join(', '))
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={template.name}
      className="w-[min(680px,calc(100vw-48px))]"
      footer={
        <Button variant="primary" onClick={() => onSave({ ...t, labels: labels.split(',').map((l) => l.trim()).filter(Boolean) })}>
          Save template
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" htmlFor="tp-name">
            <Input id="tp-name" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />
          </Field>
          <Field label="Title prefix" htmlFor="tp-prefix" hint="Placeholders: {session.build}, {metadata.tenant}, {severity}">
            <Input id="tp-prefix" value={t.titlePrefix} onChange={(e) => setT({ ...t, titlePrefix: e.target.value })} placeholder="[Web][{session.build}]" />
          </Field>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Sections</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(SECTION_LABEL) as (keyof DefectTemplate['sections'])[]).map((k) => (
              <label key={k} className="flex items-center gap-2 text-[13px]">
                <Switch checked={t.sections[k]} label={SECTION_LABEL[k]} onCheckedChange={(v) => setT({ ...t, sections: { ...t.sections, [k]: v } })} /> {SECTION_LABEL[k]}
              </label>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Severity → tracker priority</div>
          <div className="grid grid-cols-5 gap-2">
            {SEVERITIES.map((sev) => (
              <Field key={sev} label={sev} htmlFor={`tp-${sev}`}>
                <Input id={`tp-${sev}`} value={t.priorityMap[sev] ?? ''} onChange={(e) => setT({ ...t, priorityMap: { ...t.priorityMap, [sev]: e.target.value } })} />
              </Field>
            ))}
          </div>
        </div>
        <Field label="Labels" htmlFor="tp-labels">
          <Input id="tp-labels" value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="qa, found-by-tracewise" />
        </Field>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-muted">Custom tracker fields</span>
            <Button size="sm" variant="ghost" onClick={() => setT({ ...t, customFields: [...t.customFields, { field: '', value: '' }] })}>
              <Plus /> Add field
            </Button>
          </div>
          <p className="mb-2 text-[11.5px] text-subtle">Jira: a field name ("Found in build") or id (customfield_10042). JSON values like {'{"value":"Web"}'} are sent as is.</p>
          {t.customFields.map((f, i) => (
            <div key={i} className="mb-1.5 flex gap-2">
              <Input aria-label="Field" value={f.field} onChange={(e) => setT({ ...t, customFields: t.customFields.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)) })} placeholder="Found in build" className="w-56" />
              <Input aria-label="Value" value={f.value} onChange={(e) => setT({ ...t, customFields: t.customFields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} placeholder="{session.build}" />
              <Button size="icon" variant="ghost" aria-label="Remove field" onClick={() => setT({ ...t, customFields: t.customFields.filter((_, j) => j !== i) })}>
                <X />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  )
}

function BrandingSection() {
  const { settings, update, permissions } = useStore()
  const b = settings!.templates.report
  const set = (patch: Partial<ReportBranding>) => void update({ templates: { ...settings!.templates, report: { ...b, ...patch } } })
  return (
    <Section title="Report branding and layout" description="Applied to PDF, HTML and Word execution reports.">
      <Card className="divide-y divide-line">
        <Row label="Company name">
          <Input value={b.companyName} onChange={(e) => set({ companyName: e.target.value })} className="w-60" disabled={!permissions.editTemplates} />
        </Row>
        <Row label="Logo" hint="PNG or JPEG, shown at the top of reports.">
          {b.logo && <img src={b.logo} alt="" className="h-7 rounded border border-line" />}
          <label className={cn('inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-line px-2.5 text-[12px] hover:bg-hover', !permissions.editTemplates && 'pointer-events-none opacity-50')}>
            <ImagePlus className="size-3.5" /> Choose
            <input
              type="file"
              accept="image/png,image/jpeg"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                const reader = new FileReader()
                reader.onload = () => set({ logo: String(reader.result) })
                reader.readAsDataURL(file)
              }}
            />
          </label>
          {b.logo && (
            <Button size="icon-sm" variant="ghost" aria-label="Remove logo" onClick={() => set({ logo: undefined })}>
              <X />
            </Button>
          )}
        </Row>
        <Row label="Accent colour">
          <input type="color" value={b.accent} onChange={(e) => set({ accent: e.target.value })} className="h-7 w-10 cursor-pointer rounded border border-line bg-transparent" aria-label="Report accent colour" />
        </Row>
        <Row label="Footer text">
          <Input value={b.footer} onChange={(e) => set({ footer: e.target.value })} className="w-80" placeholder="Confidential · Acme QA" />
        </Row>
        <div className="grid grid-cols-2 gap-2 px-4 py-3">
          {(Object.keys(b.sections) as (keyof ReportBranding['sections'])[]).map((k) => (
            <label key={k} className="flex items-center gap-2 text-[13px] capitalize">
              <Switch checked={b.sections[k]} label={k} onCheckedChange={(v) => set({ sections: { ...b.sections, [k]: v } })} />
              {k.replace(/([A-Z])/g, ' $1').toLowerCase()}
            </label>
          ))}
        </div>
      </Card>
    </Section>
  )
}
