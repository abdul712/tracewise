import { NavLink, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { BarChart3, Bug, Circle, CircleHelp, FolderClock, Home, Layers, Plus, Search, Settings, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { UpdateStatus } from '@shared/api'
import { t } from '@/i18n'
import { api } from '@/lib/api'
import { useNow, useStore } from '@/lib/store'
import { cn, formatDuration, isMac } from '@/lib/utils'
import { Kbd } from './ui'
import { Logo } from './Logo'

const NAV = [
  { to: '/', icon: Home, label: () => t('nav.home'), end: true, tour: 'nav-home' },
  { to: '/sessions', icon: FolderClock, label: () => t('nav.sessions'), tour: 'nav-sessions' },
  { to: '/defects', icon: Bug, label: () => t('nav.defects'), tour: 'nav-defects' },
  { to: '/suites', icon: Layers, label: () => t('nav.suites'), tour: 'nav-suites' },
  { to: '/reports', icon: BarChart3, label: () => t('nav.reports'), tour: 'nav-reports' },
]

export function Sidebar({ onNewSession, onSearch }: { onNewSession(): void; onSearch(): void }) {
  const { recorder } = useStore()
  const navigate = useNavigate()
  const recording = recorder.status !== 'idle'
  const now = useNow(1000, recording)
  const [update, setUpdate] = useState<UpdateStatus | null>(null)

  useEffect(() => {
    void api.updates.status().then(setUpdate)
    return api.on('updates:status', (s) => setUpdate(s as UpdateStatus))
  }, [])

  const elapsed = recorder.startedAt ? now - recorder.startedAt - recorder.pausedMs : 0

  return (
    <aside className="flex w-[232px] shrink-0 flex-col border-r border-line bg-sidebar">
      <div className={cn('drag flex h-14 items-center gap-2.5 px-4', isMac && 'pl-[84px]')}>
        {!isMac && <Logo className="size-6" />}
        <span className="text-[14px] font-semibold tracking-tight">Tracewise</span>
      </div>

      <div className="flex flex-col gap-1.5 px-3">
        <button
          onClick={onNewSession}
          data-tour="new-session"
          className="group flex h-9 items-center gap-2 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-fg shadow-sm transition-[filter] hover:brightness-110"
        >
          <Plus className="size-4" />
          <span className="flex-1 text-left">{t('nav.newSession')}</span>
          <span className="text-[11px] opacity-70">{isMac ? '⌘N' : 'Ctrl N'}</span>
        </button>
        <button onClick={onSearch} data-tour="search" className="flex h-8 items-center gap-2 rounded-md px-3 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg">
          <Search className="size-4" />
          <span className="flex-1 text-left">{t('nav.search')}</span>
          <Kbd keys={[isMac ? '⌘' : 'Ctrl', 'K']} />
        </button>
      </div>

      <nav className="mt-4 flex flex-col gap-0.5 px-3" aria-label="Main">
        {NAV.map(({ to, icon: Icon, label, end, tour }) => (
          <NavLink
            key={to}
            data-tour={tour}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'relative flex h-8 items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors',
                isActive ? 'bg-active font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg',
              )
            }
          >
            <Icon className="size-4" />
            {label()}
          </NavLink>
        ))}
      </nav>

      <div className="flex-1" />

      <AnimatePresence>
        {recording && (
          <motion.button
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2 }}
            onClick={() => recorder.sessionId && navigate(`/session/${recorder.sessionId}`)}
            className="mx-3 mb-3 rounded-lg border border-line bg-elev p-3 text-left shadow-md"
          >
            <div className="flex items-center gap-2 text-[12px] font-medium">
              <span className="relative flex size-2.5">
                {recorder.status === 'recording' && <span className="absolute inline-flex size-full animate-ping rounded-full bg-fail opacity-60" />}
                <Circle className={cn('relative size-2.5', recorder.status === 'recording' ? 'fill-fail text-fail' : 'fill-warn text-warn')} />
              </span>
              {recorder.status === 'recording' ? 'Recording' : 'Paused'}
              <span className="ml-auto font-mono text-muted tabular-nums">{formatDuration(elapsed)}</span>
            </div>
            <div className="mt-1.5 text-[11.5px] text-muted">
              {recorder.stepCount} steps · {recorder.errorCount} {recorder.errorCount === 1 ? 'issue' : 'issues'}
            </div>
          </motion.button>
        )}
      </AnimatePresence>

      {update?.state === 'ready' && (
        <button onClick={() => void api.updates.install()} className="mx-3 mb-2 flex items-center gap-2 rounded-md bg-accent-soft px-3 py-2 text-left text-[12px] font-medium text-accent">
          <Sparkles className="size-4" />
          Restart to update to {update.version}
        </button>
      )}

      <div className="flex flex-col gap-0.5 border-t border-line px-3 py-2">
        <NavLink
          to="/help"
          data-tour="nav-help"
          className={({ isActive }) =>
            cn('flex h-8 items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors', isActive ? 'bg-active font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg')
          }
        >
          <CircleHelp className="size-4" />
          <span className="flex-1">{t('nav.help')}</span>
          <span className="text-[11px] opacity-70">F1</span>
        </NavLink>
        <NavLink
          to="/settings"
          data-tour="nav-settings"
          className={({ isActive }) =>
            cn('flex h-8 items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors', isActive ? 'bg-active font-medium text-fg' : 'text-muted hover:bg-hover hover:text-fg')
          }
        >
          <Settings className="size-4" />
          {t('nav.settings')}
        </NavLink>
      </div>
    </aside>
  )
}
