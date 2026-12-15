import { useEffect, useMemo, useState } from 'react'
import { NavLink, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  Bell,
  Bot,
  Building2,
  Camera,
  Speech,
  KeyRound,
  LayoutTemplate,
  Terminal,
  Users,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  FolderKanban,
  Info,
  Keyboard,
  Palette,
  Plug,
  Plus,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import type { UpdateStatus } from '@shared/api'
import { AI_TASKS, PROVIDER_PRESETS } from '@shared/defaults'
import type { AiTask, Hotkeys, Locator, ModelRef, Project, ProviderKind, RepoKind, ScriptFramework, TestMgmtKind, ThemePref, TrackerKind, UsageRecord } from '@shared/types'
import { ModelPicker } from '@/components/ModelPicker'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, Dialog, Field, Input, Kbd, Select, Switch, Textarea } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { EnterpriseSection } from './settings/Enterprise'
import { IntegrationsSection } from './settings/Integrations'
import { LicenseSection } from './settings/License'
import { NotificationsSection } from './settings/Notifications'
import { VoiceSection } from './settings/Voice'
import { PlatformSection } from './settings/Platform'
import { Row, Section } from './settings/shared'
import { TeamSection } from './settings/Team'
import { TemplatesSection } from './settings/Templates'
import { cn, errorMessage, formatUsd, isMac, prettyAccel } from '@/lib/utils'

const SECTIONS = [
  { id: 'appearance', label: 'Profile & appearance', icon: Palette },
  { id: 'license', label: 'License', icon: KeyRound },
  { id: 'ai', label: 'AI models', icon: Bot },
  { id: 'prompts', label: 'Prompts', icon: ScrollText },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'capture', label: 'Capture', icon: Camera },
  { id: 'voice', label: 'Voice', icon: Speech },
  { id: 'privacy', label: 'Privacy & masking', icon: ShieldCheck },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  { id: 'script', label: 'Scripts & replay', icon: Code2 },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'platform', label: 'API, CLI & plugins', icon: Terminal },
  { id: 'enterprise', label: 'Enterprise', icon: Building2 },
  { id: 'about', label: 'Updates & about', icon: Info },
] as const

/** The guide that the "?" in the header opens, for each settings section. */
const SECTION_GUIDE: Record<(typeof SECTIONS)[number]['id'], string> = {
  appearance: 'recorder-bar',
  license: 'licensing',
  ai: 'ai-setup',
  prompts: 'prompts',
  integrations: 'integrations',
  templates: 'templates',
  notifications: 'integrations',
  projects: 'integrations',
  capture: 'capture-modes',
  voice: 'voice-commands',
  privacy: 'privacy',
  shortcuts: 'keyboard-shortcuts',
  script: 'automated-scripts',
  team: 'team',
  platform: 'api-cli-mcp',
  enterprise: 'enterprise',
  about: 'troubleshooting',
}

export function SettingsScreen() {
  const { section = 'appearance' } = useParams()
  const { settings } = useStore()
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0]
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={t('nav.settings')} subtitle={current.label} help={SECTION_GUIDE[current.id]} />
      <div className="flex min-h-0 flex-1">
        <nav className="w-60 shrink-0 overflow-y-auto border-r border-line p-3" aria-label="Settings sections">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <NavLink
              key={id}
              to={`/settings/${id}`}
              className={({ isActive }) => cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px]', isActive || (id === 'appearance' && !section) ? 'bg-active font-medium' : 'text-muted hover:bg-hover hover:text-fg')}
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-8 py-7">
            {settings &&
              {
                appearance: <AppearanceSection />,
                ai: <AiSection />,
                prompts: <PromptsSection />,
                integrations: <IntegrationsSection />,
                projects: <ProjectsSection />,
                capture: <CaptureSection />,
                voice: <VoiceSection />,
                privacy: <PrivacySection />,
                shortcuts: <ShortcutsSection />,
                script: <ScriptSection />,
                about: <AboutSection />,
                license: <LicenseSection />,
                templates: <TemplatesSection />,
                notifications: <NotificationsSection />,
                team: <TeamSection />,
                platform: <PlatformSection />,
                enterprise: <EnterpriseSection />,
              }[current.id]}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------- Appearance ----------

const ACCENTS = ['#6d5efc', '#3e8bfd', '#0ea5a4', '#16a34a', '#e5484d', '#f76b15', '#d6409f']

function AppearanceSection() {
  const { settings, update } = useStore()
  const a = settings!.appearance
  return (
    <Section title="Appearance" description="Themes follow your operating system unless you pick one.">
      <div className="mb-4 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Theme">
        {(
          [
            ['system', 'System'],
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['high-contrast', 'High contrast'],
          ] as [ThemePref, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            role="radio"
            aria-checked={a.theme === id}
            onClick={() => void update({ appearance: { theme: id } })}
            className={cn('overflow-hidden rounded-lg border-2 text-left transition-colors', a.theme === id ? 'border-accent' : 'border-line hover:border-line-strong')}
          >
            <div
              className={cn(
                'flex h-16 gap-1.5 p-2',
                id === 'light' && 'bg-[#f4f4f7]',
                id === 'dark' && 'bg-[#0e0e12]',
                id === 'high-contrast' && 'bg-black',
                id === 'system' && 'bg-gradient-to-r from-[#f4f4f7] from-50% to-[#0e0e12] to-50%',
              )}
            >
              <div className={cn('w-1/3 rounded-sm', id === 'high-contrast' ? 'border border-white' : id === 'dark' ? 'bg-white/8' : 'bg-black/6')} />
              <div className={cn('flex-1 rounded-sm', id === 'high-contrast' ? 'border border-[#ffd60a]' : id === 'dark' ? 'bg-white/5' : 'bg-white shadow-sm')} />
            </div>
            <div className="px-2.5 py-1.5 text-[12.5px] font-medium">{label}</div>
          </button>
        ))}
      </div>
      <Card className="divide-y divide-line">
        <Row label="Accent colour">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={a.accent === c}
                aria-label={c}
                onClick={() => void update({ appearance: { accent: c } })}
                className={cn('size-5 rounded-full ring-offset-2 ring-offset-panel', a.accent === c && 'ring-2 ring-fg')}
                style={{ background: c }}
              />
            ))}
          </div>
        </Row>
        <Row label="Density">
          <Select value={a.density} onChange={(e) => void update({ appearance: { density: e.target.value as 'comfortable' | 'compact' } })} className="w-36">
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </Select>
        </Row>
        <Row label="Text size">
          <Select value={String(a.fontScale)} onChange={(e) => void update({ appearance: { fontScale: Number(e.target.value) } })} className="w-36">
            <option value="0.92">Small</option>
            <option value="1">Default</option>
            <option value="1.1">Large</option>
            <option value="1.2">Larger</option>
          </Select>
        </Row>
        <Row label="Recorder bar" hint="Floating sits at the top centre; docked sits in the bottom-right corner; minimal is compact.">
          <Select value={settings!.recorderLayout} onChange={(e) => void update({ recorderLayout: e.target.value as 'floating' | 'docked' | 'minimal' })} className="w-36">
            <option value="floating">Floating</option>
            <option value="docked">Docked</option>
            <option value="minimal">Minimal</option>
          </Select>
        </Row>
        <Row label="Language">
          <Select
            value={settings!.language}
            onChange={(e) => {
              void update({ language: e.target.value }).then(() => window.location.reload())
            }}
            className="w-36"
          >
            <option value="en">English</option>
            <option value="es">Español</option>
          </Select>
        </Row>
      </Card>
      <Section title="Profile" description="Shown as the tester on sessions, reports and debrief comments.">
        <Card className="divide-y divide-line">
          <Row label="Name">
            <Input value={settings!.profile.name} onChange={(e) => void update({ profile: { name: e.target.value } })} className="w-60" />
          </Row>
          <Row label="Email">
            <Input type="email" value={settings!.profile.email} onChange={(e) => void update({ profile: { email: e.target.value } })} className="w-60" />
          </Row>
        </Card>
      </Section>
    </Section>
  )
}

// ---------- AI ----------

function AiSection() {
  const { settings, update, reload } = useStore()
  const ai = settings!.ai
  const [adding, setAdding] = useState(false)
  const [picker, setPicker] = useState<{ task: AiTask; slot: 'primary' | number } | null>(null)
  const [usage, setUsage] = useState<UsageRecord[]>([])
  const [testing, setTesting] = useState<string | null>(null)

  useEffect(() => {
    void api.ai.usage().then(setUsage)
  }, [])

  const month = useMemo(() => {
    const start = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
    const rows = usage.filter((u) => u.timestamp >= start)
    return { cost: rows.reduce((s, u) => s + (u.costUsd ?? 0), 0), tokens: rows.reduce((s, u) => s + u.inputTokens + u.outputTokens, 0), calls: rows.length }
  }, [usage])

  const label = (ref: ModelRef | null) => {
    if (!ref) return null
    const p = ai.providers.find((x) => x.id === ref.providerId)
    return p ? { provider: p.label, model: ref.model } : null
  }

  const setRef = (task: AiTask, slot: 'primary' | number, ref: ModelRef | null) => {
    const route = ai.routes[task]
    if (slot === 'primary') void update({ ai: { routes: { [task]: { primary: ref } } } })
    else {
      const fallbacks = [...route.fallbacks]
      if (ref) fallbacks[slot] = ref
      else fallbacks.splice(slot, 1)
      void update({ ai: { routes: { [task]: { fallbacks } } } })
    }
  }

  const applyToAll = (ref: ModelRef) => {
    const routes = Object.fromEntries(AI_TASKS.map(({ task }) => [task, { primary: ref }]))
    void update({ ai: { routes } })
    toast.success('Model set for every task')
  }

  return (
    <>
      <Section
        title="Providers"
        description="Bring your own key. Keys live in your system keychain and never appear in logs or exports."
        action={
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
            <Plus /> Add provider
          </Button>
        }
      >
        <Card className="divide-y divide-line">
          {ai.providers.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No providers yet. Add Claude, OpenAI, OpenRouter, Gemini, a local Ollama model or any OpenAI-compatible endpoint.</p>}
          {ai.providers.map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3">
              <Switch checked={p.enabled} label={`Enable ${p.label}`} onCheckedChange={(enabled) => void update({ ai: { providers: ai.providers.map((x) => (x.id === p.id ? { ...x, enabled } : x)) } })} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {p.label}
                  {PROVIDER_PRESETS[p.kind].local && <Badge tone="info">Local</Badge>}
                </div>
                <div className="truncate text-[12px] text-muted">{p.baseUrl || PROVIDER_PRESETS[p.kind].baseUrl || 'api.anthropic.com'} · {p.hasKey ? 'Key stored' : PROVIDER_PRESETS[p.kind].needsKey ? 'No key' : 'No key needed'}</div>
              </div>
              <Button
                size="sm"
                loading={testing === p.id}
                onClick={async () => {
                  setTesting(p.id)
                  const r = await api.ai.testProvider(p.id)
                  setTesting(null)
                  r.ok ? toast.success(r.message) : toast.error('Connection failed', { description: r.message })
                }}
              >
                {t('common.test')}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${p.label}`}
                onClick={() => {
                  if (window.confirm(`Remove ${p.label} and its key?`)) void api.ai.removeProvider(p.id).then(reload)
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </Card>
      </Section>

      <Section title="Model for each task" description="Pick a fast, cheap model for clean-up and a strong one for defects and scripts. Fallbacks take over on errors or rate limits.">
        <Card className="divide-y divide-line">
          {AI_TASKS.map(({ task, label: taskLabel, hint }) => {
            const route = ai.routes[task]
            const primary = label(route.primary)
            return (
              <div key={task} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="w-44 shrink-0">
                    <div className="text-[13px]">{taskLabel}</div>
                    <div className="text-[11.5px] text-subtle">{hint}</div>
                  </div>
                  <button onClick={() => setPicker({ task, slot: 'primary' })} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-panel px-2.5 text-left text-[12.5px] shadow-sm hover:bg-hover" disabled={!ai.providers.length}>
                    {primary ? (
                      <>
                        <span className="text-muted">{primary.provider}</span>
                        <span className="truncate font-mono text-[12px]">{primary.model}</span>
                      </>
                    ) : (
                      <span className="text-subtle">Choose a model…</span>
                    )}
                  </button>
                  {route.primary && (
                    <Button size="sm" variant="ghost" onClick={() => applyToAll(route.primary!)} title="Use this model for every task">
                      Use for all
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setPicker({ task, slot: route.fallbacks.length })} disabled={!route.primary}>
                    <Plus /> Fallback
                  </Button>
                </div>
                {route.fallbacks.length > 0 && (
                  <div className="mt-2 ml-[188px] flex flex-wrap gap-1.5">
                    {route.fallbacks.map((f, i) => (
                      <span key={i} className="flex h-6 items-center gap-1.5 rounded-sm bg-hover pr-1 pl-2 text-[11.5px]">
                        <span className="text-subtle">then</span>
                        <span className="font-mono">{f.model}</span>
                        <button aria-label="Remove fallback" onClick={() => setRef(task, i, null)} className="text-subtle hover:text-fg">
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </Card>
      </Section>

      <AdvancedRoutes />

      <Section title="Privacy and spend">
        <Card className="divide-y divide-line">
          <Row label="Redact before every AI call" hint="Masks passwords, tokens, card numbers and your masking rules.">
            <Switch checked={ai.redact} label="Redact before AI calls" onCheckedChange={(redact) => void update({ ai: { redact } })} />
          </Row>
          <Row label="Local-only mode" hint="Only Ollama, LM Studio or localhost endpoints are used. No session data leaves this machine for AI.">
            <Switch checked={ai.localOnly} label="Local-only mode" onCheckedChange={(localOnly) => void update({ ai: { localOnly } })} />
          </Row>
          <Row label="Rewrite steps after each session" hint="Uses the step clean-up model to turn raw events into readable steps.">
            <Switch checked={ai.cleanSteps} label="Rewrite steps" onCheckedChange={(cleanSteps) => void update({ ai: { cleanSteps } })} />
          </Row>
          <Row label="Budget alert at" hint="Warn when spend passes this share of the monthly budget.">
            <Input type="number" min={10} max={100} className="w-20" value={ai.budgetAlertPct} onChange={(e) => void update({ ai: { budgetAlertPct: Number(e.target.value) || 80 } })} />
            <span className="text-[13px] text-muted">%</span>
          </Row>
          <Row label="Monthly budget" hint={`This month: ${formatUsd(month.cost)} across ${month.calls} calls · ${month.tokens.toLocaleString()} tokens`}>
            <span className="text-[13px] text-muted">$</span>
            <Input
              type="number"
              min={0}
              step={1}
              className="w-24"
              placeholder="No cap"
              value={ai.monthlyBudgetUsd ?? ''}
              onChange={(e) => void update({ ai: { monthlyBudgetUsd: e.target.value === '' ? null : Number(e.target.value) } })}
            />
          </Row>
        </Card>
      </Section>

      <AddProviderDialog open={adding} onOpenChange={setAdding} onAdded={reload} />
      {picker && (
        <ModelPicker
          open
          onOpenChange={(v) => !v && setPicker(null)}
          title={`${AI_TASKS.find((x) => x.task === picker.task)!.label}: ${picker.slot === 'primary' ? 'model' : 'fallback model'}`}
          value={picker.slot === 'primary' ? ai.routes[picker.task].primary : null}
          onPick={(ref) => setRef(picker.task, picker.slot, ref)}
        />
      )}
    </>
  )
}

/** Max tokens, temperature and timeout per task, behind an "Advanced" toggle. */
function AdvancedRoutes() {
  const { settings, update } = useStore()
  const [open, setOpen] = useState(false)
  const routes = settings!.ai.routes
  return (
    <Section title="Advanced" action={<Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} per-task limits</Button>}>
      {open && (
        <Card className="overflow-hidden">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] text-subtle uppercase">
                <th className="px-4 py-2 font-medium">Task</th>
                <th className="px-2 py-2 font-medium">Max tokens</th>
                <th className="px-2 py-2 font-medium">Temperature</th>
                <th className="px-4 py-2 font-medium">Timeout (s)</th>
              </tr>
            </thead>
            <tbody>
              {AI_TASKS.map(({ task, label }) => (
                <tr key={task} className="border-b border-line last:border-0">
                  <td className="px-4 py-2">{label}</td>
                  <td className="px-2 py-2">
                    <Input type="number" min={64} className="h-7 w-24" value={routes[task].maxTokens} onChange={(e) => void update({ ai: { routes: { [task]: { maxTokens: Number(e.target.value) || 1000 } } } })} aria-label={`${label} max tokens`} />
                  </td>
                  <td className="px-2 py-2">
                    <Input
                      type="number"
                      step={0.1}
                      min={0}
                      max={2}
                      className="h-7 w-20"
                      placeholder="Default"
                      value={routes[task].temperature ?? ''}
                      onChange={(e) => void update({ ai: { routes: { [task]: { temperature: e.target.value === '' ? undefined : Number(e.target.value) } } } })}
                      aria-label={`${label} temperature`}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <Input type="number" min={5} className="h-7 w-20" value={Math.round(routes[task].timeoutMs / 1000)} onChange={(e) => void update({ ai: { routes: { [task]: { timeoutMs: (Number(e.target.value) || 60) * 1000 } } } })} aria-label={`${label} timeout`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-4 py-2 text-[11.5px] text-subtle">Current Claude models ignore temperature; Tracewise only sends it to providers that accept it.</p>
        </Card>
      )}
    </Section>
  )
}

function AddProviderDialog({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange(v: boolean): void; onAdded(): void }) {
  const [kind, setKind] = useState<ProviderKind>('anthropic')
  const [key, setKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [label, setLabel] = useState('')
  const [region, setRegion] = useState('us-east-1')
  const [busy, setBusy] = useState(false)
  const preset = PROVIDER_PRESETS[kind]

  async function add() {
    setBusy(true)
    try {
      const p = await api.ai.addProvider({ kind, label: label.trim() || preset.label, baseUrl: baseUrl.trim() || undefined, extra: kind === 'bedrock' ? { region } : undefined, enabled: true }, key.trim() || undefined)
      const r = await api.ai.testProvider(p.id)
      r.ok ? toast.success(`${p.label} connected`, { description: r.message }) : toast.warning(`${p.label} added, but the test failed`, { description: r.message })
      onAdded()
      onOpenChange(false)
      setKey('')
      setBaseUrl('')
      setLabel('')
    } catch (err) {
      toast.error('Could not add provider', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add AI provider"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void add()} loading={busy} disabled={(preset.needsKey && !key.trim()) || ((kind === 'custom' || kind === 'azure') && !baseUrl.trim())}>
            Add and test
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Field label="Provider" htmlFor="ap-kind">
          <Select id="ap-kind" value={kind} onChange={(e) => setKind(e.target.value as ProviderKind)}>
            {(Object.keys(PROVIDER_PRESETS) as ProviderKind[]).map((k) => (
              <option key={k} value={k}>
                {PROVIDER_PRESETS[k].label}
              </option>
            ))}
          </Select>
        </Field>
        {(kind === 'custom' || kind === 'azure' || preset.local) && (
          <Field
            label={kind === 'azure' ? 'Resource endpoint' : 'Base URL'}
            htmlFor="ap-url"
            hint={kind === 'azure' ? 'https://<resource>.openai.azure.com. Use your deployment names as model ids.' : 'The OpenAI-compatible /v1 endpoint, e.g. your company gateway.'}
          >
            <Input id="ap-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={kind === 'azure' ? 'https://acme.openai.azure.com' : (preset.baseUrl ?? 'https://gateway.example.com/v1')} />
          </Field>
        )}
        {kind === 'bedrock' && (
          <Field label="AWS region" htmlFor="ap-region">
            <Input id="ap-region" value={region} onChange={(e) => setRegion(e.target.value)} placeholder="us-east-1" />
          </Field>
        )}
        <Field
          label={kind === 'bedrock' ? 'Access key (ACCESS_KEY_ID:SECRET, optional)' : preset.needsKey ? 'API key' : 'API key (optional)'}
          htmlFor="ap-key"
          hint={
            preset.docs ? (
              <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => void api.app.openExternal(preset.docs)}>
                Get a key <ExternalLink className="size-3" />
              </button>
            ) : undefined
          }
        >
          <Input id="ap-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
        </Field>
        <Field label="Display name" htmlFor="ap-label">
          <Input id="ap-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={preset.label} />
        </Field>
      </div>
    </Dialog>
  )
}

// ---------- Prompts ----------

function PromptsSection() {
  const { settings, update } = useStore()
  const [task, setTask] = useState<AiTask>('defect')
  const [text, setText] = useState('')
  const [defaultText, setDefaultText] = useState('')
  const stored = settings!.ai.prompts[task]

  useEffect(() => {
    void api.ai.defaultPrompt(task).then((d) => {
      setDefaultText(d)
      setText(settings!.ai.prompts[task]?.system ?? d)
    })
  }, [task]) // eslint-disable-line react-hooks/exhaustive-deps

  const [sessions, setSessions] = useState<{ id: string; title: string }[]>([])
  const [sample, setSample] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  useEffect(() => {
    void api.sessions.list().then((l) => {
      setSessions(l.filter((x) => x.status === 'ended').slice(0, 30))
      setSample((cur) => cur || l.find((x) => x.status === 'ended')?.id || '')
    })
  }, [])
  const save = () => {
    const history = stored ? [{ system: stored.system, version: stored.version, updatedAt: stored.updatedAt }, ...(stored.history ?? [])].slice(0, 20) : []
    void update({ ai: { prompts: { ...settings!.ai.prompts, [task]: { task, system: text, version: (stored?.version ?? 0) + 1, updatedAt: Date.now(), history } } } }).then(() => toast.success('Prompt saved'))
  }
  const runPreview = async () => {
    setPreviewing(true)
    setPreview(null)
    try {
      setPreview(await api.ai.previewPrompt(task, text, sample))
    } catch (err) {
      toast.error('Preview failed', { description: errorMessage(err) })
    } finally {
      setPreviewing(false)
    }
  }

  return (
    <Section title="Prompt library" description="Edit the instructions each AI task uses. Saving creates a new version; reset returns to the built-in prompt.">
      <div className="mb-3 flex flex-wrap gap-1.5">
        {AI_TASKS.map(({ task: id, label }) => (
          <button key={id} onClick={() => setTask(id)} className={cn('h-7 rounded-full border px-3 text-[12.5px]', task === id ? 'border-accent bg-accent-soft font-medium text-fg' : 'border-line text-muted hover:bg-hover')}>
            {label}
            {settings!.ai.prompts[id] && <span className="ml-1.5 text-[11px] text-accent">v{settings!.ai.prompts[id]!.version}</span>}
          </button>
        ))}
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={16} className="font-mono text-[12px]" aria-label="Prompt text" />
      <div className="mt-3 flex items-center gap-2">
        <span className="text-[12px] text-subtle">{stored ? `Custom · version ${stored.version} · ${new Date(stored.updatedAt).toLocaleString()}` : 'Built-in prompt'}</span>
        <div className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          disabled={!stored}
          onClick={() => {
            const prompts = { ...settings!.ai.prompts }
            delete prompts[task]
            setText(defaultText)
            void update({ ai: { prompts } }).then(() => toast.success('Reset to the built-in prompt'))
          }}
        >
          <RotateCcw /> Reset to built-in
        </Button>
        <Button size="sm" variant="primary" onClick={save} disabled={text === (stored?.system ?? defaultText)}>
          Save version
        </Button>
      </div>
      {stored?.history?.length ? (
        <details className="mt-3 text-[12.5px]">
          <summary className="cursor-pointer text-muted">Earlier versions ({stored.history.length})</summary>
          <div className="mt-2 flex flex-col gap-1">
            {stored.history.map((h) => (
              <div key={h.version} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-hover">
                <span className="w-10 font-mono text-[11.5px]">v{h.version}</span>
                <span className="flex-1 text-muted">{new Date(h.updatedAt).toLocaleString()}</span>
                <Button size="sm" variant="ghost" onClick={() => setText(h.system)}>
                  Load
                </Button>
              </div>
            ))}
          </div>
        </details>
      ) : null}
      {!['transcribe'].includes(task) && (
        <Card className="mt-5 p-4">
          <div className="mb-2 text-[13px] font-medium">Preview against a sample session</div>
          <div className="flex gap-2">
            <Select value={sample} onChange={(e) => setSample(e.target.value)} aria-label="Sample session">
              {sessions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Select>
            <Button onClick={() => void runPreview()} loading={previewing} disabled={!sample}>
              Run preview
            </Button>
          </div>
          {preview !== null && <pre className="mt-3 max-h-80 overflow-auto rounded-md border border-line bg-elev p-3 text-[12px] whitespace-pre-wrap selectable">{preview}</pre>}
        </Card>
      )}
    </Section>
  )
}

// ---------- Projects ----------

function emptyProject(): Project {
  return { id: '', name: '', environments: [{ name: 'staging', baseUrl: '' }], allowlist: [], tracker: { kind: null }, createdAt: 0 }
}

function ProjectsSection() {
  const [projects, setProjects] = useState<Project[]>([])
  const [editing, setEditing] = useState<Project | null>(null)
  const load = () => void api.projects.list().then(setProjects)
  useEffect(load, [])

  return (
    <Section
      title="Workspace profiles"
      description="Per project: environments and URLs, which hosts are recorded, and tracker defaults."
      action={
        <Button size="sm" variant="primary" onClick={() => setEditing(emptyProject())}>
          <Plus /> New project
        </Button>
      }
    >
      <Card className="divide-y divide-line">
        {projects.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No projects. Sessions work without one; projects pre-fill environments and keep recordings to your app's domains.</p>}
        {projects.map((p) => (
          <div key={p.id} className="flex items-center gap-3 px-4 py-3">
            <FolderKanban className="size-4 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">{p.name}</div>
              <div className="truncate text-[12px] text-muted">
                {p.environments.map((e) => e.name).join(', ')}
                {p.allowlist.length ? ` · records ${p.allowlist.join(', ')}` : ''}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
              Edit
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Delete ${p.name}`}
              onClick={() => {
                if (window.confirm(`Delete project ${p.name}? Sessions are kept.`)) void api.projects.remove(p.id).then(load)
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </Card>
      {editing && <ProjectDialog project={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </Section>
  )
}

function ProjectDialog({ project, onClose, onSaved }: { project: Project; onClose(): void; onSaved(): void }) {
  const { settings } = useStore()
  const [p, setP] = useState<Project>(project)
  const [allow, setAllow] = useState(project.allowlist.join(', '))
  const [labels, setLabels] = useState((project.tracker.labels ?? []).join(', '))
  const save = async () => {
    await api.projects.save({
      ...p,
      allowlist: allow.split(/[,\s]+/).filter(Boolean),
      environments: p.environments.filter((e) => e.name.trim()),
      tracker: { ...p.tracker, labels: labels.split(',').map((l) => l.trim()).filter(Boolean) },
    })
    onSaved()
    onClose()
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={project.id ? `Edit ${project.name}` : 'New project'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!p.name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name" htmlFor="pj-name">
          <Input id="pj-name" autoFocus value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <div>
          <div className="mb-1.5 text-[12px] font-medium text-muted">Environments</div>
          <div className="flex flex-col gap-2">
            {p.environments.map((env, i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label="Environment name" value={env.name} onChange={(e) => setP({ ...p, environments: p.environments.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} className="w-36" placeholder="staging" />
                <Input aria-label="Environment URL" value={env.baseUrl} onChange={(e) => setP({ ...p, environments: p.environments.map((x, j) => (j === i ? { ...x, baseUrl: e.target.value } : x)) })} placeholder="https://staging.example.com" />
                <Button size="icon" variant="ghost" aria-label="Remove environment" onClick={() => setP({ ...p, environments: p.environments.filter((_, j) => j !== i) })}>
                  <X />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="ghost" className="self-start" onClick={() => setP({ ...p, environments: [...p.environments, { name: '', baseUrl: '' }] })}>
              <Plus /> Add environment
            </Button>
          </div>
        </div>
        <Field label="Record only these domains" htmlFor="pj-allow" hint="Comma-separated. Subdomains are included. Leave empty to record every site.">
          <Input id="pj-allow" value={allow} onChange={(e) => setAllow(e.target.value)} placeholder="example.com, auth.example.com" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Default tracker" htmlFor="pj-tracker">
            <Select id="pj-tracker" value={p.tracker.kind ?? ''} onChange={(e) => setP({ ...p, tracker: { ...p.tracker, kind: (e.target.value || null) as TrackerKind | null } })}>
              <option value="">None</option>
              <option value="jira">Jira</option>
              <option value="github">GitHub Issues</option>
              <option value="linear">Linear</option>
            </Select>
          </Field>
          <Field label="Project key / repo / team" htmlFor="pj-key">
            <Input id="pj-key" value={p.tracker.projectKey ?? ''} onChange={(e) => setP({ ...p, tracker: { ...p.tracker, projectKey: e.target.value } })} placeholder="QA" />
          </Field>
          <Field label="Labels" htmlFor="pj-labels">
            <Input id="pj-labels" value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="regression, web" />
          </Field>
          <Field label="Default assignee" htmlFor="pj-assignee">
            <Input id="pj-assignee" value={p.tracker.assignee ?? ''} onChange={(e) => setP({ ...p, tracker: { ...p.tracker, assignee: e.target.value } })} />
          </Field>
          <Field label="Issue type" htmlFor="pj-issuetype">
            <Input id="pj-issuetype" value={p.tracker.issueType ?? ''} onChange={(e) => setP({ ...p, tracker: { ...p.tracker, issueType: e.target.value } })} placeholder="Bug" />
          </Field>
          <Field label="Components" htmlFor="pj-components">
            <Input id="pj-components" value={(p.tracker.components ?? []).join(', ')} onChange={(e) => setP({ ...p, tracker: { ...p.tracker, components: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } })} placeholder="Web" />
          </Field>
          <Field label="Defect template" htmlFor="pj-template">
            <Select id="pj-template" value={p.templateId ?? ''} onChange={(e) => setP({ ...p, templateId: e.target.value || undefined })}>
              <option value="">Workspace default</option>
              {(settings?.templates.defects ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Test management" htmlFor="pj-tm">
            <Select id="pj-tm" value={p.testManagement?.kind ?? ''} onChange={(e) => setP({ ...p, testManagement: { ...p.testManagement, kind: (e.target.value || null) as TestMgmtKind | null } })}>
              <option value="">None</option>
              {(['xray', 'zephyr', 'testrail', 'qtest', 'testmo', 'qase'] as const).map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Test project key" htmlFor="pj-tmkey">
            <Input id="pj-tmkey" value={p.testManagement?.projectKey ?? ''} onChange={(e) => setP({ ...p, testManagement: { kind: p.testManagement?.kind ?? null, ...p.testManagement, projectKey: e.target.value } })} />
          </Field>
          <Field label="Repository for tests" htmlFor="pj-repo">
            <Select id="pj-repo" value={p.repo?.kind ?? ''} onChange={(e) => setP({ ...p, repo: { ...p.repo, kind: (e.target.value || null) as RepoKind | null } })}>
              <option value="">None</option>
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
              <option value="bitbucket">Bitbucket</option>
              <option value="azuredevops">Azure Repos</option>
            </Select>
          </Field>
          <Field label="Repository" htmlFor="pj-reponame">
            <Input id="pj-reponame" value={p.repo?.repo ?? ''} onChange={(e) => setP({ ...p, repo: { kind: p.repo?.kind ?? null, ...p.repo, repo: e.target.value } })} placeholder="acme/web" />
          </Field>
        </div>
      </div>
    </Dialog>
  )
}

// ---------- Capture ----------

function CaptureSection() {
  const { settings, update } = useStore()
  const c = settings!.capture
  const [ignore, setIgnore] = useState(c.ignoreConsole.join('\n'))
  const [testIds, setTestIds] = useState(c.testIdAttributes.join(', '))
  const [ffmpeg, setFfmpeg] = useState<boolean | null>(null)
  const [installing, setInstalling] = useState(false)
  const videoOk = useFeature('video')
  const replayOk = useFeature('instantReplay')
  const screenOk = useFeature('screenMode')
  useEffect(() => {
    void api.app.info().then((i) => setFfmpeg(i.ffmpeg))
  }, [])
  return (
    <>
      <Section title="Default capture mode">
        <Card className="divide-y divide-line">
          <Row label="Mode" hint="Browser gives full detail. Embedded opens a WebView inside Tracewise. Screen records any app with OCR step names.">
            <Select value={c.mode} onChange={(e) => void update({ capture: { mode: e.target.value as typeof c.mode } })} className="w-48">
              <option value="browser">Browser (Playwright)</option>
              <option value="embedded">Embedded WebView</option>
              <option value="screen" disabled={!screenOk}>
                Screen{!screenOk ? ' (Pro)' : ''}
              </option>
            </Select>
          </Row>
          <Row label="Record keystrokes in screen mode" hint="Off records “Type text” without the characters.">
            <Switch checked={c.screenRecordKeys} label="Record keystrokes" onCheckedChange={(screenRecordKeys) => void update({ capture: { screenRecordKeys } })} />
          </Row>
        </Card>
      </Section>
      <Section title="Video and instant replay">
        <Card className="divide-y divide-line">
          <Row label="Video support" hint="Uses Playwright's ffmpeg build (VP8/WebM, LGPL). About 2 MB.">
            {ffmpeg ? (
              <Badge tone="pass">Installed</Badge>
            ) : (
              <Button
                size="sm"
                loading={installing}
                onClick={async () => {
                  setInstalling(true)
                  try {
                    await api.app.installVideoSupport()
                    setFfmpeg(true)
                    toast.success('Video support installed')
                  } catch (err) {
                    toast.error('Install failed', { description: errorMessage(err) })
                  } finally {
                    setInstalling(false)
                  }
                }}
              >
                Install
              </Button>
            )}
          </Row>
          <Row label="Record the whole session as video" hint={videoOk ? undefined : 'Pro'}>
            <Switch checked={c.video} disabled={!videoOk} label="Record video" onCheckedChange={(video) => void update({ capture: { video } })} />
          </Row>
          <Row label="Instant replay length" hint={replayOk ? 'Saved automatically when a step fails, or with the replay hotkey.' : 'Pro'}>
            <Input type="number" min={1} max={10} className="w-20" disabled={!replayOk} value={c.replayMinutes} onChange={(e) => void update({ capture: { replayMinutes: Math.min(10, Math.max(1, Number(e.target.value))) } })} />
            <span className="text-[12.5px] text-muted">minutes</span>
          </Row>
        </Card>
      </Section>
      <Section title="Checks">
        <Card className="divide-y divide-line">
          <Row label="Visual anomalies" hint="Broken or mismatched images, overlapping controls, overflow, clipped text.">
            <Switch checked={c.visualChecks} label="Visual checks" onCheckedChange={(visualChecks) => void update({ capture: { visualChecks } })} />
          </Row>
          <Row label="Accessibility" hint="axe-core WCAG 2.2 AA rules, serious and critical issues, once per page.">
            <Switch checked={c.a11yChecks} label="Accessibility checks" onCheckedChange={(a11yChecks) => void update({ capture: { a11yChecks } })} />
          </Row>
          <Row label="Performance" hint="Flags LCP over 2.5 s, load over 5 s and layout shift over 0.1.">
            <Switch checked={c.perfChecks} label="Performance checks" onCheckedChange={(perfChecks) => void update({ capture: { perfChecks } })} />
          </Row>
        </Card>
      </Section>
      <Section title="Browser">
        <Card className="divide-y divide-line">
          <Row label="Test id attributes" hint="Checked in order. The first one found becomes a getByTestId locator.">
            <Input value={testIds} onChange={(e) => setTestIds(e.target.value)} onBlur={() => void update({ capture: { testIdAttributes: testIds.split(',').map((x) => x.trim()).filter(Boolean) } })} className="w-72 font-mono text-[12px]" />
          </Row>
          <Row label="Browser profile" hint="Reuse a profile folder to keep SSO and logins between sessions. Empty starts fresh each time.">
            <Input value={c.profileDir} onChange={(e) => void update({ capture: { profileDir: e.target.value } })} className="w-72 font-mono text-[12px]" placeholder="~/.tracewise/chrome-profile" />
          </Row>
          <Row label="Browser" hint="Uses the browser installed on this computer, so your fonts, codecs and policies match real users.">
            <Select value={c.browser} onChange={(e) => void update({ capture: { browser: e.target.value as typeof c.browser } })} className="w-48">
              <option value="chrome">Google Chrome</option>
              <option value="msedge">Microsoft Edge</option>
              <option value="chromium">Chromium (Playwright)</option>
            </Select>
          </Row>
          <Row label="Screenshots">
            <Select value={c.screenshotMode} onChange={(e) => void update({ capture: { screenshotMode: e.target.value as typeof c.screenshotMode } })} className="w-48">
              <option value="every-step">Every step</option>
              <option value="on-change">When the page changes</option>
            </Select>
          </Row>
          <Row label="Playwright trace" hint="Full DOM snapshots for npx playwright show-trace. Contains unredacted page data.">
            <Switch checked={c.recordTrace} label="Record trace" onCheckedChange={(recordTrace) => void update({ capture: { recordTrace } })} />
          </Row>
          <Row label="Network log (HAR)" hint="Headers and timings, without response bodies.">
            <Switch checked={c.recordHar} label="Record HAR" onCheckedChange={(recordHar) => void update({ capture: { recordHar } })} />
          </Row>
        </Card>
      </Section>
      <Section title="What counts as a failure">
        <Card className="divide-y divide-line">
          <Row label="Console errors">
            <Switch checked={c.failOnConsoleError} label="Fail on console errors" onCheckedChange={(failOnConsoleError) => void update({ capture: { failOnConsoleError } })} />
          </Row>
          <Row label="HTTP status at or above">
            <Select value={String(c.failOnHttpStatus)} onChange={(e) => void update({ capture: { failOnHttpStatus: Number(e.target.value) } })} className="w-28">
              <option value="400">400</option>
              <option value="500">500</option>
            </Select>
          </Row>
          <Row label="Slow request threshold" hint="Requests slower than this are flagged as timeouts.">
            <Input type="number" min={1} className="w-20" value={c.slowRequestMs / 1000} onChange={(e) => void update({ capture: { slowRequestMs: Math.max(1, Number(e.target.value)) * 1000 } })} />
            <span className="text-[12.5px] text-muted">seconds</span>
          </Row>
        </Card>
      </Section>
      <Section title="Ignore console messages" description="One per line. Messages containing any of these are not recorded.">
        <Textarea value={ignore} onChange={(e) => setIgnore(e.target.value)} onBlur={() => void update({ capture: { ignoreConsole: ignore.split('\n').map((s) => s.trim()).filter(Boolean) } })} rows={5} className="font-mono text-[12px]" />
      </Section>
    </>
  )
}

// ---------- Privacy ----------

function PrivacySection() {
  const { settings, update } = useStore()
  const rules = settings!.masking
  const [kind, setKind] = useState<'selector' | 'regex'>('selector')
  const [value, setValue] = useState('')
  return (
    <>
      <Section title="Masking rules" description="CSS selectors are blacked out in screenshots. Regular expressions are redacted from text before any AI call, export or upload.">
        <Card className="divide-y divide-line">
          {rules.map((r, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5">
              <Badge tone={r.kind === 'selector' ? 'info' : 'accent'}>{r.kind === 'selector' ? 'Selector' : 'Regex'}</Badge>
              <span className="flex-1 truncate font-mono text-[12px]">{r.value}</span>
              <Button size="icon-sm" variant="ghost" aria-label="Remove rule" onClick={() => void update({ masking: rules.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <form
            className="flex gap-2 px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (!value.trim()) return
              if (kind === 'regex') {
                try {
                  new RegExp(value)
                } catch {
                  toast.error('That regular expression is not valid')
                  return
                }
              }
              void update({ masking: [...rules, { kind, value: value.trim() }] })
              setValue('')
            }}
          >
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'selector' | 'regex')} className="w-32" aria-label="Rule type">
              <option value="selector">Selector</option>
              <option value="regex">Regex</option>
            </Select>
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'selector' ? '.account-number, [name=ssn]' : '\\bACCT-\\d+\\b'} className="font-mono text-[12px]" aria-label="Rule" />
            <Button type="submit">Add</Button>
          </form>
        </Card>
      </Section>
      <Section title="Data">
        <Card className="divide-y divide-line">
          <Row label="Encrypted at rest" hint="Sessions, screenshots and logs are encrypted with a key held in your system keychain.">
            <CheckCircle2 className="size-4 text-pass" />
          </Row>
          <Row label="Crash reports" hint="Opt-in. Stack traces only; no test data, URLs or keys.">
            <Switch checked={settings!.privacy.crashReports} label="Crash reports" onCheckedChange={(crashReports) => void update({ privacy: { crashReports } })} />
          </Row>
          <Row label="Anonymous usage analytics" hint="Opt-in feature counts only. Never session content, URLs or keys.">
            <Switch checked={settings!.privacy.analytics} label="Anonymous analytics" onCheckedChange={(analytics) => void update({ privacy: { analytics } })} />
          </Row>
        </Card>
      </Section>
    </>
  )
}

// ---------- Shortcuts ----------

function toAccelerator(e: React.KeyboardEvent): string | null {
  if (['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return null
  const parts: string[] = []
  if (e.metaKey || e.ctrlKey) parts.push('CommandOrControl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (!parts.length) return null
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  return [...parts, key].join('+')
}

function ShortcutsSection() {
  const { settings, update } = useStore()
  const [recording, setRecording] = useState<keyof Hotkeys | null>(null)
  const items: [keyof Hotkeys, string][] = [
    ['note', 'Add note'],
    ['assert', 'Assert an element'],
    ['fail', 'Mark fail'],
    ['screenshot', 'Screenshot'],
    ['pause', 'Pause / resume'],
    ['voice', 'Voice note (start / stop)'],
    ['replay', 'Save instant replay'],
    ['command', 'Voice command (talk / run)'],
  ]
  return (
    <>
      <Section title="Recording shortcuts" description="Work system-wide while a session is recording, even when the browser has focus. Click a shortcut, then press the new keys.">
        <Card className="divide-y divide-line">
          {items.map(([id, label]) => (
            <Row key={id} label={label}>
              <button
                onClick={() => setRecording(id)}
                onKeyDown={(e) => {
                  if (recording !== id) return
                  e.preventDefault()
                  if (e.key === 'Escape') return setRecording(null)
                  const accel = toAccelerator(e)
                  if (accel) {
                    void update({ hotkeys: { [id]: accel } })
                    setRecording(null)
                  }
                }}
                onBlur={() => setRecording(null)}
                className={cn('flex h-8 min-w-36 items-center justify-center rounded-md border px-3 text-[12px]', recording === id ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:bg-hover')}
              >
                {recording === id ? 'Press keys…' : <Kbd keys={prettyAccel(settings!.hotkeys[id])} />}
              </button>
            </Row>
          ))}
        </Card>
      </Section>
      <Section title="App shortcuts">
        <Card className="divide-y divide-line">
          <Row label="Command palette"><Kbd keys={[isMac ? '⌘' : 'Ctrl', 'K']} /></Row>
          <Row label="New session"><Kbd keys={[isMac ? '⌘' : 'Ctrl', 'N']} /></Row>
          <Row label="Settings"><Kbd keys={[isMac ? '⌘' : 'Ctrl', ',']} /></Row>
          <Row label="Next / previous step"><Kbd keys={['↑', '↓']} /></Row>
        </Card>
      </Section>
    </>
  )
}

// ---------- Script ----------

const LOCATOR_LABEL: Record<Locator['kind'], string> = {
  testid: 'Test id',
  role: 'Role and name',
  label: 'Label',
  placeholder: 'Placeholder',
  alt: 'Alt text',
  title: 'Title',
  text: 'Text',
  css: 'CSS selector',
  xpath: 'XPath',
  screen: 'Screen point (OCR)',
}

function ScriptSection() {
  const { settings, update } = useStore()
  const s = settings!.script
  const r = settings!.replay
  const y = settings!.sync
  const frameworksOk = useFeature('frameworks')
  const poOk = useFeature('pageObjects')
  const healOk = useFeature('selfHealing')
  const syncOk = useFeature('twoWaySync')
  const verifyOk = useFeature('fixVerification')
  const move = (i: number, d: -1 | 1) => {
    const order = [...s.locatorOrder]
    const j = i + d
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    void update({ script: { locatorOrder: order } })
  }
  return (
    <>
    <Section title="Script output">
      <Card className="mb-4 divide-y divide-line">
        <Row label="Framework">
          <Select value={s.framework} onChange={(e) => void update({ script: { framework: e.target.value as ScriptFramework } })} className="w-56">
            <option value="playwright-ts">Playwright · TypeScript</option>
            <option value="playwright-js">Playwright · JavaScript</option>
            <option value="cypress" disabled={!frameworksOk}>Cypress{!frameworksOk ? ' (Pro)' : ''}</option>
            <option value="selenium-java" disabled={!frameworksOk}>Selenium · Java{!frameworksOk ? ' (Pro)' : ''}</option>
            <option value="selenium-python" disabled={!frameworksOk}>Selenium · Python{!frameworksOk ? ' (Pro)' : ''}</option>
            <option value="selenium-csharp" disabled={!frameworksOk}>Selenium · C#{!frameworksOk ? ' (Pro)' : ''}</option>
          </Select>
        </Row>
        <Row label="Page objects" hint={poOk ? 'One class per page with a locator for each element the test touches (Playwright).' : 'Pro'}>
          <Switch checked={s.pageObjects} disabled={!poOk} label="Page objects" onCheckedChange={(pageObjects) => void update({ script: { pageObjects } })} />
        </Row>
        <Row label="Data-driven tests" hint={poOk ? 'Typed values move to a JSON data file; the test runs once per row.' : 'Pro'}>
          <Switch checked={s.dataDriven} disabled={!poOk} label="Data-driven" onCheckedChange={(dataDriven) => void update({ script: { dataDriven } })} />
        </Row>
        <Row label="Reuse login state" hint={poOk ? 'Detected logins move to auth.setup and other tests start signed in (Playwright).' : 'Pro'}>
          <Switch checked={s.reuseLogin} disabled={!poOk} label="Reuse login" onCheckedChange={(reuseLogin) => void update({ script: { reuseLogin } })} />
        </Row>
        <Row label="Naming">
          <Select value={s.naming} onChange={(e) => void update({ script: { naming: e.target.value as typeof s.naming } })} className="w-40">
            <option value="camel">camelCase</option>
            <option value="snake">snake_case</option>
            <option value="pascal">PascalCase</option>
          </Select>
        </Row>
        <Row label="Folders" hint="Tests, page objects and data">
          {(['tests', 'pages', 'data'] as const).map((k) => (
            <Input key={k} aria-label={`${k} folder`} value={s.folders[k]} onChange={(e) => void update({ script: { folders: { ...s.folders, [k]: e.target.value || k } } })} className="w-24 font-mono text-[12px]" />
          ))}
        </Row>
      </Card>
      <div className="mb-2 text-[12.5px] text-muted">Locator preference: the first one recorded as unique is used.</div>
      <Card className="divide-y divide-line">
        {s.locatorOrder.map((k, i) => (
          <div key={k} className="flex items-center gap-3 px-4 py-2">
            <span className="w-5 font-mono text-[12px] text-subtle">{i + 1}</span>
            <span className="flex-1 text-[13px]">{LOCATOR_LABEL[k]}</span>
            <Button size="icon-sm" variant="ghost" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
              ↑
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === s.locatorOrder.length - 1}>
              ↓
            </Button>
          </div>
        ))}
      </Card>
    </Section>
    <Section title="Replay" description="Used by replay verification, regression suites and fix verification.">
      <Card className="divide-y divide-line">
        <Row label="Attempts per replay" hint="More attempts find more flaky steps.">
          <Input type="number" min={1} max={10} className="w-20" value={r.attempts} onChange={(e) => void update({ replay: { attempts: Math.min(10, Math.max(1, Number(e.target.value))) } })} />
        </Row>
        <Row label="Step timeout">
          <Input type="number" min={1} className="w-20" value={r.stepTimeoutMs / 1000} onChange={(e) => void update({ replay: { stepTimeoutMs: Math.max(1, Number(e.target.value)) * 1000 } })} />
          <span className="text-[12.5px] text-muted">seconds</span>
        </Row>
        <Row label="Heal broken locators" hint="Try the other recorded locators when the preferred one no longer matches.">
          <Switch checked={r.heal} label="Heal locators" onCheckedChange={(heal) => void update({ replay: { heal } })} />
        </Row>
        <Row label="Heal with AI" hint={healOk ? 'Ask the locator-healing model to pick the element when every recorded locator fails.' : 'Enterprise'}>
          <Switch checked={r.aiHeal} disabled={!healOk} label="AI healing" onCheckedChange={(aiHeal) => void update({ replay: { aiHeal } })} />
        </Row>
        <Row label="Run in the background" hint="Headless browser. Turn off to watch replays.">
          <Switch checked={r.headless} label="Headless" onCheckedChange={(headless) => void update({ replay: { headless } })} />
        </Row>
      </Card>
    </Section>
    <Section title="Tracker sync and fix verification">
      <Card className="divide-y divide-line">
        <Row label="Sync tracker statuses" hint={syncOk ? 'Pull the status of filed defects on a schedule.' : 'Team'}>
          <Switch checked={y.enabled} disabled={!syncOk} label="Sync" onCheckedChange={(enabled) => void update({ sync: { enabled } })} />
          <Input type="number" min={1} className="w-20" value={y.intervalMin} onChange={(e) => void update({ sync: { intervalMin: Math.max(1, Number(e.target.value)) } })} aria-label="Sync interval" />
          <span className="text-[12.5px] text-muted">min</span>
        </Row>
        <Row label="Verify fixes when an issue is resolved" hint={verifyOk ? 'Replays the session up to the failing step and reports the result.' : 'Enterprise'}>
          <Switch checked={y.verifyOnResolve} disabled={!verifyOk} label="Verify on resolve" onCheckedChange={(verifyOnResolve) => void update({ sync: { verifyOnResolve } })} />
        </Row>
        <Row label="Comment the result on the issue">
          <Switch checked={y.commentResults} label="Comment results" onCheckedChange={(commentResults) => void update({ sync: { commentResults } })} />
        </Row>
      </Card>
    </Section>
    </>
  )
}

// ---------- About ----------

function AboutSection() {
  const { settings, update, reload } = useStore()
  const [info, setInfo] = useState<{ version: string; platform: string; arch: string } | null>(null)
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    void api.app.info().then(setInfo)
    void api.updates.status().then(setStatus)
    return api.on('updates:status', (s) => setStatus(s as UpdateStatus))
  }, [])
  return (
    <>
      <Section title="Updates">
        <Card className="divide-y divide-line">
          <Row label="Version" hint={info ? `${info.platform} · ${info.arch}` : undefined}>
            <span className="font-mono text-[12.5px]">{info?.version}</span>
          </Row>
          <Row label="Release channel">
            <Select value={settings!.updates.channel} onChange={(e) => void update({ updates: { channel: e.target.value as 'stable' | 'beta' } })} className="w-32">
              <option value="stable">Stable</option>
              <option value="beta">Beta</option>
            </Select>
          </Row>
          <Row label="Download updates automatically">
            <Switch checked={settings!.updates.auto} label="Automatic updates" onCheckedChange={(auto) => void update({ updates: { auto } })} />
          </Row>
          <Row label="Status" hint={status?.message}>
            {status?.state === 'ready' ? (
              <Button size="sm" variant="primary" onClick={() => void api.updates.install()}>
                Restart to update
              </Button>
            ) : (
              <Button size="sm" onClick={() => void api.updates.check().then(setStatus)} disabled={status?.state === 'disabled' || status?.state === 'checking'}>
                Check now
              </Button>
            )}
          </Row>
        </Card>
      </Section>
      <Section title="Share your setup" description="Export settings as JSON so a whole team can use one setup. API keys and tokens are never included.">
        <div className="flex gap-2">
          <Button onClick={() => void api.settings.export().then((p) => p && toast.success('Settings exported', { description: p }))}>
            <Download /> Export settings
          </Button>
          <Button
            onClick={() =>
              void api.settings.import().then(
                (s) => s && reload().then(() => toast.success('Settings imported. Re-enter API keys for providers.')),
                (err) => toast.error('Import failed', { description: errorMessage(err) }),
              )
            }
          >
            <Upload /> Import settings
          </Button>
        </div>
      </Section>
      <FeedbackSection />
      <Section title="About">
        <p className="text-[13px] leading-relaxed text-muted">
          Tracewise Community edition, open source under the Apache-2.0 licence.{' '}
          <button className="text-accent hover:underline" onClick={() => void api.app.openExternal('https://github.com/abdul712/tracewise')}>
            GitHub
          </button>
        </p>
      </Section>
    </>
  )
}

function FeedbackSection() {
  const [message, setMessage] = useState('')
  const [diag, setDiag] = useState(true)
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <Section title="Send feedback" description="Opens a prefilled GitHub issue. The diagnostics bundle is saved for you to review and attach; it holds no session content, keys or URLs.">
      <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} placeholder="What happened, or what would you like to see?" aria-label="Feedback" />
      <div className="mt-2 flex items-center gap-3">
        <label className="flex items-center gap-2 text-[12.5px] text-muted">
          <input type="checkbox" checked={diag} onChange={(e) => setDiag(e.target.checked)} className="accent-[var(--accent)]" /> Include diagnostics
        </label>
        <button className="text-[12.5px] text-accent hover:underline" onClick={() => void api.app.diagnostics().then(setPreview)}>
          Review diagnostics
        </button>
        <div className="flex-1" />
        <Button variant="primary" disabled={!message.trim()} onClick={() => void api.app.feedback(message, diag).then(() => setMessage(''))}>
          Send feedback
        </Button>
      </div>
      {preview && <pre className="mt-3 max-h-72 overflow-auto rounded-md border border-line bg-elev p-3 font-mono text-[11px] selectable">{preview}</pre>}
    </Section>
  )
}
