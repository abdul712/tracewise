import { useEffect, useState } from 'react'
import { Command } from 'cmdk'
import { useNavigate } from 'react-router-dom'
import { Dialog as D } from 'radix-ui'
import { BarChart3, BookOpen, Bug, Camera, CheckCircle2, CircleHelp, Compass, FolderClock, Home, Layers, Moon, Pause, Play, Plus, Search, Settings, Square, Sun } from 'lucide-react'
import type { Session } from '@shared/types'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { relativeTime } from '@/lib/utils'
import { GUIDES } from '@/guides'
import { tour } from '@/lib/tour'

export function CommandPalette({ open, onOpenChange, onNewSession }: { open: boolean; onOpenChange(v: boolean): void; onNewSession(): void }) {
  const navigate = useNavigate()
  const { settings, update, recorder } = useStore()
  const [sessions, setSessions] = useState<Session[]>([])
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (open) {
      setSearch('')
      void api.sessions.list().then(setSessions)
    }
  }, [open])

  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }
  const item = 'flex h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 text-[13px] text-fg data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:text-muted'
  const group = '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-subtle [&_[cmdk-group-heading]]:uppercase'
  const recording = recorder.status !== 'idle'
  const dark = document.documentElement.dataset.theme !== 'light'

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/25" />
        <D.Content className="fixed top-[16vh] left-1/2 z-50 w-[min(600px,calc(100vw-48px))] -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-panel shadow-lg outline-none">
          <D.Title className="sr-only">Command palette</D.Title>
          <D.Description className="sr-only">Search sessions and run commands</D.Description>
          <Command loop>
            <Command.Input value={search} onValueChange={setSearch} placeholder="Type a command, or search sessions and guides…" className="h-12 w-full border-b border-line bg-transparent px-4 text-[14px] outline-none placeholder:text-subtle" />
            <Command.List className="max-h-[380px] overflow-y-auto p-1.5">
              <Command.Empty className="py-8 text-center text-[13px] text-muted">No results.</Command.Empty>
              {recording && (
                <Command.Group heading="Recorder" className={group}>
                  <Command.Item className={item} onSelect={() => run(() => void (recorder.status === 'paused' ? api.recorder.resume() : api.recorder.pause()))}>
                    {recorder.status === 'paused' ? <Play /> : <Pause />}
                    {recorder.status === 'paused' ? 'Resume recording' : 'Pause recording'}
                  </Command.Item>
                  <Command.Item className={item} onSelect={() => run(() => void api.recorder.toggleAssert())}>
                    <CheckCircle2 /> Add assertion (click an element)
                  </Command.Item>
                  <Command.Item className={item} onSelect={() => run(() => void api.recorder.screenshot())}>
                    <Camera /> Take screenshot
                  </Command.Item>
                  <Command.Item className={item} onSelect={() => run(() => void api.recorder.stop())}>
                    <Square /> Stop and review
                  </Command.Item>
                </Command.Group>
              )}
              <Command.Group heading="Actions" className={group}>
                <Command.Item className={item} onSelect={() => run(onNewSession)}>
                  <Plus /> New session
                </Command.Item>
                <Command.Item
                  className={item}
                  onSelect={() => run(() => void update({ appearance: { theme: dark ? 'light' : 'dark' } }))}
                  disabled={!settings}
                >
                  {dark ? <Sun /> : <Moon />} Switch to {dark ? 'light' : 'dark'} theme
                </Command.Item>
              </Command.Group>
              <Command.Group heading="Go to" className={group}>
                <Command.Item className={item} onSelect={() => run(() => navigate('/'))}>
                  <Home /> Home
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/sessions'))}>
                  <FolderClock /> Sessions
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/defects'))}>
                  <Bug /> Defects
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/reports'))}>
                  <BarChart3 /> Reports
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/suites'))}>
                  <Layers /> Regression suites
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/help'))} keywords={['help', 'guides', 'docs', 'manual', 'how']}>
                  <CircleHelp /> Help & guides
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => { navigate('/'); setTimeout(() => tour.start(), 250) })} keywords={['tour', 'walkthrough', 'onboarding', 'help']}>
                  <Compass /> Take the product tour
                </Command.Item>
                <Command.Item className={item} onSelect={() => run(() => navigate('/sessions?ask=1'))} keywords={['ask', 'search', 'question']}>
                  <Search /> Ask across sessions
                </Command.Item>
                {['ai', 'integrations', 'capture', 'projects', 'templates', 'team', 'license', 'platform', 'enterprise', 'appearance'].map((s) => (
                  <Command.Item key={s} className={item} onSelect={() => run(() => navigate(`/settings/${s}`))} keywords={['settings', s]}>
                    <Settings /> Settings · {s === 'ai' ? 'AI models' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </Command.Item>
                ))}
              </Command.Group>
              {search.trim().length > 1 && (
                <Command.Group heading="Guides" className={group}>
                  {GUIDES.map((g) => (
                    <Command.Item key={g.id} value={`guide ${g.title}`} keywords={[g.summary, ...g.topics]} className={item} onSelect={() => run(() => navigate(`/help/${g.id}`))}>
                      <BookOpen />
                      <span className="flex-1 truncate">{g.title}</span>
                      <span className="text-[11.5px] text-subtle">{g.category}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {sessions.length > 0 && (
                <Command.Group heading="Sessions" className={group}>
                  {sessions.slice(0, 50).map((s) => (
                    <Command.Item key={s.id} value={`${s.title} ${s.startUrl} ${s.id}`} className={item} onSelect={() => run(() => navigate(`/session/${s.id}`))}>
                      <FolderClock />
                      <span className="flex-1 truncate">{s.title}</span>
                      <span className="text-[11.5px] text-subtle">{relativeTime(s.startedAt)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
