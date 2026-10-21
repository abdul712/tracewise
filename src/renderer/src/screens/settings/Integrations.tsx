import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ExternalLink, Search, XCircle } from 'lucide-react'
import { CATEGORY_LABEL, INTEGRATIONS, type IntegrationCategory, type IntegrationDef } from '@shared/integrations'
import { FEATURES } from '@shared/editions'
import { EditionBadge } from '@/components/Gate'
import { Badge, Button, Card, Field, Input, Select } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage } from '@/lib/utils'
import { Section } from './shared'

const CATEGORIES: IntegrationCategory[] = ['tracker', 'testmgmt', 'repo', 'ci', 'messaging', 'docs', 'observability']

/** Card-based marketplace: every connector has its settings, a connection test and its edition. */
export function IntegrationsSection() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<IntegrationCategory | 'all' | 'connected'>('all')
  const { settings } = useStore()
  const shown = useMemo(
    () =>
      INTEGRATIONS.filter(
        (i) =>
          (category === 'all' || (category === 'connected' ? settings?.integrations[i.id]?.enabled : i.categories.includes(category))) &&
          (!query || `${i.name} ${i.blurb}`.toLowerCase().includes(query.toLowerCase())),
      ),
    [query, category, settings],
  )
  return (
    <Section title="Integrations" description="Connect trackers, test management, source control, messaging, docs and observability. Secrets are stored in your system keychain.">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-64">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search integrations" className="pl-8" aria-label="Search integrations" />
        </div>
        {(['all', 'connected', ...CATEGORIES] as const).map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={cn('h-7 rounded-full border px-3 text-[12px]', category === c ? 'border-accent bg-accent-soft font-medium' : 'border-line text-muted hover:bg-hover')}
          >
            {c === 'all' ? 'All' : c === 'connected' ? 'Connected' : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        {shown.map((def) => (
          <IntegrationCard key={def.id} def={def} />
        ))}
      </div>
      <p className="mt-4 text-[12px] text-subtle">Plugins can add more connectors. See Settings → Platform.</p>
    </Section>
  )
}

function IntegrationCard({ def }: { def: IntegrationDef }) {
  const { settings, permissions } = useStore()
  const state = settings?.integrations[def.id]
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...Object.fromEntries(def.fields.filter((f) => f.options).map((f) => [f.key, f.options![0].value])), ...(state?.values ?? {}) }))
  const [secret, setSecret] = useState('')
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const connected = Boolean(state?.enabled && (!def.secret || state.hasSecret))
  const missing = def.fields.filter((f) => f.required && !values[f.key]?.trim())
  const feature = def.edition === 'pro' ? (def.categories.includes('testmgmt') ? 'testManagement' : def.categories.includes('tracker') ? 'extraTrackers' : def.categories.includes('observability') ? 'observability' : def.id === 'email' ? 'email' : 'pullRequests') : def.edition === 'team' ? (def.categories.includes('messaging') ? 'messaging' : 'docs') : null

  async function save() {
    setBusy(true)
    try {
      await api.integrations.save(def.id, values, true, secret || undefined)
      const r = await api.integrations.test(def.id)
      setStatus(r)
      if (r.ok) {
        setSecret('')
        setOpen(false)
        toast.success(`${def.name} connected`, { description: r.message })
      }
    } catch (err) {
      setStatus({ ok: false, message: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="flex flex-col p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-md bg-hover text-[13px] font-semibold">{def.name[0]}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-medium">
            {def.name}
            {connected ? <Badge tone="pass">Connected</Badge> : state?.enabled ? <Badge tone="warn">Incomplete</Badge> : null}
            {feature && feature in FEATURES && <EditionBadge feature={feature as keyof typeof FEATURES} />}
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted">{def.blurb}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {def.categories.map((c) => (
              <span key={c} className="text-[10.5px] text-subtle">
                {CATEGORY_LABEL[c]}
              </span>
            ))}
          </div>
          {status && (
            <p className={cn('mt-2 flex items-center gap-1.5 text-[12px]', status.ok ? 'text-pass' : 'text-fail')}>
              {status.ok ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}
              {status.message}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1.5">
          {connected && (
            <Button
              size="sm"
              loading={busy && !open}
              onClick={async () => {
                setBusy(true)
                setStatus(await api.integrations.test(def.id))
                setBusy(false)
              }}
            >
              Test
            </Button>
          )}
          <Button size="sm" variant={connected ? 'ghost' : 'primary'} onClick={() => setOpen((v) => !v)} disabled={!permissions.manageKeys}>
            {connected ? 'Edit' : 'Connect'}
          </Button>
        </div>
      </div>
      {open && (
        <form
          className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          {def.fields.map((f) => (
            <Field key={f.key} label={f.label} htmlFor={`${def.id}-${f.key}`} hint={f.help} className={def.fields.length === 1 ? 'col-span-2' : ''}>
              {f.options ? (
                <Select id={`${def.id}-${f.key}`} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id={`${def.id}-${f.key}`}
                  type={f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text'}
                  value={values[f.key] ?? ''}
                  placeholder={f.placeholder}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                />
              )}
            </Field>
          ))}
          {def.secret && (
            <Field
              label={def.secret.label}
              htmlFor={`${def.id}-secret`}
              className="col-span-2"
              hint={
                def.secret.help?.startsWith('http') ? (
                  <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => void api.app.openExternal(def.secret!.help!)}>
                    Where to get it <ExternalLink className="size-3" />
                  </button>
                ) : (
                  def.secret.help
                )
              }
            >
              <Input id={`${def.id}-secret`} type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={state?.hasSecret ? 'Stored. Leave blank to keep it.' : ''} />
            </Field>
          )}
          <div className="col-span-2 flex justify-between gap-2">
            {state ? (
              <Button
                type="button"
                variant="ghost"
                className="text-fail"
                onClick={() =>
                  void api.integrations.remove(def.id).then(() => {
                    setOpen(false)
                    setStatus(null)
                  })
                }
              >
                Disconnect
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={busy} disabled={missing.length > 0 || (Boolean(def.secret) && !secret && !state?.hasSecret)}>
                Save and test
              </Button>
            </div>
          </div>
        </form>
      )}
    </Card>
  )
}
