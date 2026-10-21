import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { ArrowRight, Bug, CircleDot, Compass, Globe, Play, X } from 'lucide-react'
import type { HomeStats } from '@shared/api'
import type { Defect, Session } from '@shared/types'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, EmptyState, SectionTitle } from '@/components/ui'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { tour } from '@/lib/tour'
import { cn, formatDuration, formatUsd, hostOf, relativeTime } from '@/lib/utils'

export function SessionRow({ s, onClick }: { s: Session; onClick(): void }) {
  const failed = (s.failureCount ?? 0) > 0
  const live = s.status !== 'ended'
  return (
    <button onClick={onClick} className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-hover">
      <div className={cn('grid size-8 shrink-0 place-items-center rounded-md', live ? 'bg-fail/12 text-fail' : failed ? 'bg-fail/10 text-fail' : 'bg-pass/10 text-pass')}>
        {live ? <CircleDot className="size-4 animate-pulse" /> : <Globe className="size-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{s.title}</div>
        <div className="truncate text-[12px] text-muted">
          {hostOf(s.startUrl)} · {s.stepCount ?? 0} steps{s.endedAt ? ` · ${formatDuration(s.endedAt - s.startedAt)}` : ''}
        </div>
      </div>
      {live ? <Badge tone="fail">Recording</Badge> : failed ? <Badge tone="fail">{s.failureCount} failed</Badge> : <Badge tone="pass">Passed</Badge>}
      <span className="w-24 text-right text-[12px] text-subtle">{relativeTime(s.startedAt)}</span>
    </button>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="px-4 py-3.5">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="text-[11.5px] text-subtle">{sub}</div>}
    </Card>
  )
}

export function HomeScreen({ onNewSession }: { onNewSession(url?: string): void }) {
  const navigate = useNavigate()
  const { recorder, settings, update } = useStore()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [stats, setStats] = useState<HomeStats | null>(null)
  const [defects, setDefects] = useState<Defect[]>([])
  const [url, setUrl] = useState('')

  useEffect(() => {
    void Promise.all([api.sessions.list(), api.sessions.stats(), api.sessions.defects()]).then(([list, st, all]) => {
      setSessions(list)
      setStats(st)
      setDefects(all.filter((d) => d.status === 'draft').slice(0, 5))
    })
  }, [recorder.status])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={t('nav.home')} help="quick-start" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-8">
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            <h1 className="text-[24px] font-semibold tracking-tight">{t('home.greeting')}</h1>
            <p className="mt-1 text-[13.5px] text-muted">{t('home.subtitle')}</p>
            <form
              className="mt-5 flex max-w-2xl items-center gap-2 rounded-lg border border-line bg-panel p-1.5 pl-3.5 shadow-md focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-soft"
              onSubmit={(e) => {
                e.preventDefault()
                onNewSession(url || undefined)
              }}
            >
              <Globe className="size-4 text-subtle" />
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste the URL you want to test" className="h-8 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-subtle" aria-label="URL to test" />
              <Button type="submit" variant="primary" disabled={recorder.status !== 'idle'}>
                <Play className="fill-current" /> {t('session.start')}
              </Button>
            </form>
          </motion.div>

          {settings?.onboarded && !settings.tourSeen && (
            <div className="mt-5 flex max-w-2xl items-center gap-3 rounded-lg border border-line bg-accent-soft/60 px-3.5 py-2.5">
              <Compass className="size-4 shrink-0 text-accent" />
              <p className="flex-1 text-[12.5px]">
                New here? Take a one-minute tour, or open{' '}
                <button className="font-medium text-accent hover:underline" onClick={() => navigate('/help')}>
                  Help & guides
                </button>{' '}
                at any time with F1.
              </p>
              <Button size="sm" variant="primary" onClick={() => tour.start()}>
                Start tour
              </Button>
              <button aria-label="Dismiss" onClick={() => void update({ tourSeen: true })} className="rounded p-1 text-muted hover:bg-hover hover:text-fg">
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {stats && stats.sessions > 0 && (
            <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t('stats.sessions')} value={String(stats.sessions)} sub={`${stats.steps} steps recorded`} />
              <Stat label={t('stats.passRate')} value={stats.passRate === null ? '—' : `${Math.round(stats.passRate * 100)}%`} sub="Sessions without failures" />
              <Stat label={t('stats.defects')} value={String(stats.defectsFiled)} sub={`${stats.defectsOpen} drafts`} />
              <Stat label={t('stats.aiCost')} value={formatUsd(stats.aiCostMonth)} sub="Estimated" />
            </div>
          )}

          <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
            <section>
              <SectionTitle
                action={
                  sessions && sessions.length > 0 ? (
                    <button className="flex items-center gap-1 text-[12px] text-muted hover:text-fg" onClick={() => navigate('/sessions')}>
                      View all <ArrowRight className="size-3.5" />
                    </button>
                  ) : null
                }
              >
                {t('home.recent')}
              </SectionTitle>
              <Card className="divide-y divide-line overflow-hidden">
                {sessions === null ? (
                  <div className="h-40" />
                ) : sessions.length === 0 ? (
                  <EmptyState
                    icon={<Play />}
                    title={t('home.empty.title')}
                    body={t('home.empty.body')}
                    action={
                      <Button variant="primary" onClick={() => onNewSession('https://demo.playwright.dev/todomvc')}>
                        Try it on a demo app
                      </Button>
                    }
                  />
                ) : (
                  sessions.slice(0, 8).map((s) => <SessionRow key={s.id} s={s} onClick={() => navigate(`/session/${s.id}`)} />)
                )}
              </Card>
            </section>
            <section>
              <SectionTitle>{t('home.openDefects')}</SectionTitle>
              <Card className="divide-y divide-line overflow-hidden">
                {defects.length === 0 ? (
                  <p className="px-4 py-6 text-center text-[12.5px] text-muted">No drafts waiting to be filed.</p>
                ) : (
                  defects.map((d) => (
                    <button key={d.id} onClick={() => navigate(`/session/${d.sessionId}`)} className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-hover">
                      <Bug className="mt-0.5 size-4 shrink-0 text-warn" />
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-[12.5px] font-medium">{d.title}</div>
                        <div className="text-[11.5px] text-muted capitalize">{d.severity}</div>
                      </div>
                    </button>
                  ))
                )}
              </Card>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
