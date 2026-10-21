import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { DropdownMenu, Tabs } from 'radix-ui'
import { Bug, CheckCircle2, ExternalLink, Inbox, MoreHorizontal, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import type { GuestReport } from '@shared/api'
import type { Defect } from '@shared/types'
import { EditionBadge } from '@/components/Gate'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, EmptyState, Spinner } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { cn, errorMessage, relativeTime } from '@/lib/utils'

const SEV_TONE = { blocker: 'fail', critical: 'fail', major: 'warn', minor: 'neutral', trivial: 'neutral' } as const

export function DefectsScreen() {
  const navigate = useNavigate()
  const { settings } = useStore()
  const syncOk = useFeature('twoWaySync')
  const verifyOk = useFeature('fixVerification')
  const sharing = useFeature('sharing')
  const [defects, setDefects] = useState<Defect[] | null>(null)
  const [filter, setFilter] = useState<'all' | 'draft' | 'filed' | 'resolved'>('all')
  const [syncing, setSyncing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [guests, setGuests] = useState<GuestReport[] | null>(null)

  const load = useCallback(() => void api.sessions.defects().then(setDefects), [])
  useEffect(() => {
    load()
    return api.on('defects:changed', load)
  }, [load])
  useEffect(() => {
    if (sharing && settings?.team.user) api.team.guestReports().then(setGuests, () => setGuests([]))
  }, [sharing, settings?.team.user])

  const shown = (defects ?? []).filter((d) => filter === 'all' || (filter === 'resolved' ? d.trackerResolved : d.status === filter && !(filter === 'filed' && d.trackerResolved)))

  async function sync() {
    setSyncing(true)
    try {
      const r = await api.trackers.sync()
      toast.success(`Synced: ${r.updated} updated${r.verified ? `, ${r.verified} verified` : ''}`)
      for (const e of r.errors) toast.warning(e)
      load()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSyncing(false)
    }
  }

  async function verify(d: Defect) {
    setBusy(d.id)
    try {
      const run = await api.runs.verify(d.id)
      run.status === 'passed' ? toast.success(`Fix verified for ${d.trackerKey ?? d.title}`) : toast.error(`Still failing: ${d.trackerKey ?? d.title}`, { description: run.error ?? run.results.find((r) => r.status === 'failed')?.error })
      load()
    } catch (err) {
      toast.error('Verification could not run', { description: errorMessage(err) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        help="sync-and-verify"
        title={t('nav.defects')}
        subtitle={defects ? `${defects.filter((d) => d.status === 'filed').length} filed · ${defects.filter((d) => d.status === 'draft').length} drafts · ${defects.filter((d) => d.trackerResolved).length} resolved` : undefined}
        actions={
          <Button size="sm" onClick={() => void sync()} loading={syncing} disabled={!syncOk}>
            <RefreshCw /> Sync statuses <EditionBadge feature="twoWaySync" />
          </Button>
        }
      />
      <Tabs.Root defaultValue="defects" className="flex min-h-0 flex-1 flex-col">
        <Tabs.List className="flex h-10 shrink-0 items-end gap-1 border-b border-line px-5">
          {[
            ['defects', 'Defects'],
            ['guests', `Guest reports${guests?.filter((g) => g.status === 'new').length ? ` (${guests.filter((g) => g.status === 'new').length})` : ''}`],
          ].map(([v, l]) => (
            <Tabs.Trigger key={v} value={v} className="-mb-px h-9 border-b-2 border-transparent px-2.5 text-[13px] text-muted data-[state=active]:border-accent data-[state=active]:font-medium data-[state=active]:text-fg">
              {l}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="defects" className="min-h-0 flex-1 overflow-y-auto outline-none">
          <div className="mx-auto max-w-5xl px-8 py-6">
            <div className="mb-4 flex w-fit rounded-md border border-line bg-panel p-0.5" role="radiogroup" aria-label="Filter defects">
              {(['all', 'draft', 'filed', 'resolved'] as const).map((f) => (
                <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={cn('h-7 rounded-sm px-3 text-[12.5px] capitalize', filter === f ? 'bg-active font-medium' : 'text-muted hover:text-fg')}>
                  {f === 'draft' ? 'Drafts' : f}
                </button>
              ))}
            </div>
            <Card className="divide-y divide-line overflow-hidden">
              {defects && shown.length === 0 ? (
                <EmptyState icon={<Bug />} title="No defects" body="Draft defects from failed steps in any session. They appear here, with their tracker status once filed." />
              ) : (
                shown.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                    <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => navigate(`/session/${d.sessionId}`)}>
                      <Bug className={cn('size-4 shrink-0', d.severity === 'blocker' || d.severity === 'critical' ? 'text-fail' : 'text-warn')} />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium">{d.title}</div>
                        <div className="text-[12px] text-muted">
                          {relativeTime(d.createdAt)}
                          {d.lastSyncedAt ? ` · synced ${relativeTime(d.lastSyncedAt)}` : ''}
                        </div>
                      </div>
                    </button>
                    <Badge tone={SEV_TONE[d.severity]} className="capitalize">
                      {d.severity}
                    </Badge>
                    {d.verification && (
                      <Badge tone={d.verification.status === 'passed' ? 'pass' : 'fail'}>
                        {d.verification.status === 'passed' ? <ShieldCheck className="size-3" /> : <XCircle className="size-3" />}
                        {d.verification.status === 'passed' ? 'Fix verified' : 'Fix failed'}
                      </Badge>
                    )}
                    {d.status === 'filed' && d.trackerUrl ? (
                      <button onClick={() => void api.app.openExternal(d.trackerUrl!)} className="flex items-center gap-1 text-[12px] font-medium text-accent hover:underline">
                        {d.trackerKey}
                        {d.trackerStatus && <span className={cn('font-normal', d.trackerResolved ? 'text-pass' : 'text-muted')}>· {d.trackerStatus}</span>}
                        <ExternalLink className="size-3" />
                      </button>
                    ) : (
                      <Badge>Draft</Badge>
                    )}
                    {d.status === 'filed' && <DefectMenu defect={d} verifyOk={verifyOk} syncOk={syncOk} busy={busy === d.id} onVerify={() => void verify(d)} onChanged={load} />}
                  </div>
                ))
              )}
            </Card>
          </div>
        </Tabs.Content>
        <Tabs.Content value="guests" className="min-h-0 flex-1 overflow-y-auto outline-none">
          <GuestInbox guests={guests} onChanged={(id) => api.team.guestReports().then(setGuests).then(() => navigate(`/session/${id}`))} />
        </Tabs.Content>
      </Tabs.Root>
    </div>
  )
}

function DefectMenu({ defect, verifyOk, syncOk, busy, onVerify, onChanged }: { defect: Defect; verifyOk: boolean; syncOk: boolean; busy: boolean; onVerify(): void; onChanged(): void }) {
  const [transitions, setTransitions] = useState<{ id: string; name: string }[] | null>(null)
  const item = 'flex h-8 cursor-default items-center gap-2 rounded-sm px-2 text-[13px] outline-none data-[highlighted]:bg-hover data-[disabled]:opacity-45 [&_svg]:size-4 [&_svg]:text-muted'
  return (
    <DropdownMenu.Root onOpenChange={(o) => o && syncOk && !transitions && void api.trackers.transitions(defect.id).then(setTransitions, () => setTransitions([]))}>
      <DropdownMenu.Trigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Defect actions" loading={busy}>
          <MoreHorizontal />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-50 min-w-56 rounded-md border border-line bg-panel p-1 shadow-lg">
          <DropdownMenu.Item className={item} disabled={!verifyOk} onSelect={onVerify}>
            <CheckCircle2 /> Verify fix now {!verifyOk && <span className="ml-auto text-[10px] text-accent">ENTERPRISE</span>}
          </DropdownMenu.Item>
          {syncOk && <DropdownMenu.Separator className="my-1 h-px bg-line" />}
          {syncOk && <DropdownMenu.Label className="px-2 py-1 text-[11px] font-semibold text-subtle uppercase">Move to</DropdownMenu.Label>}
          {syncOk && !transitions && (
            <div className="px-2 py-1">
              <Spinner />
            </div>
          )}
          {transitions?.map((tr) => (
            <DropdownMenu.Item
              key={tr.id}
              className={item}
              onSelect={() =>
                void api.trackers.transition(defect.id, tr.id).then(
                  () => {
                    toast.success(`${defect.trackerKey} → ${tr.name}`)
                    onChanged()
                  },
                  (err) => toast.error(errorMessage(err)),
                )
              }
            >
              {tr.name}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

function GuestInbox({ guests, onChanged }: { guests: GuestReport[] | null; onChanged(sessionId: string): void }) {
  const { settings } = useStore()
  if (!settings?.team.user)
    return (
      <EmptyState
        icon={<Inbox />}
        title="Guest reporting portal"
        body="Clients and stakeholders report issues from a simple web form on your team server, with no Tracewise install. Sign in to your team in Settings → Team to see their reports here."
      />
    )
  if (!guests) return <div className="grid h-40 place-items-center"><Spinner /></div>
  if (!guests.length) return <EmptyState icon={<Inbox />} title="No guest reports" body={`Share ${settings.team.serverUrl.replace(/\/+$/, '')}/guest/<workspace> with guests to collect reports.`} />
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3 px-8 py-6">
      {guests.map((g) => (
        <Card key={g.id} className="flex gap-4 p-4">
          {g.screenshot && <img src={g.screenshot} alt="" className="h-24 w-40 shrink-0 rounded border border-line object-cover object-top" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[13.5px] font-medium">{g.title}</span>
              <Badge tone={g.status === 'new' ? 'accent' : 'neutral'} className="capitalize">
                {g.status}
              </Badge>
            </div>
            <p className="mt-1 line-clamp-3 text-[12.5px] text-muted">{g.description}</p>
            <div className="mt-1 text-[11.5px] text-subtle">
              {g.email ?? 'Anonymous'} · {relativeTime(g.createdAt)} {g.url ? `· ${g.url}` : ''}
            </div>
          </div>
          {g.status === 'new' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                void api.team.triage(g.id).then(
                  (id) => {
                    toast.success('Draft defect created from the guest report')
                    onChanged(id)
                  },
                  (err) => toast.error(errorMessage(err)),
                )
              }
            >
              Triage
            </Button>
          )}
        </Card>
      ))}
    </div>
  )
}
