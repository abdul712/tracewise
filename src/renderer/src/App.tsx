import { useEffect, useState } from 'react'
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { toast, Toaster } from 'sonner'
import { AnimatePresence, motion } from 'motion/react'
import { CommandPalette } from './components/CommandPalette'
import { NewSessionDialog, type NewSessionPrefill } from './components/NewSessionDialog'
import { AppBanners } from './components/AppBanners'
import { ScreenCapture } from './screens/ScreenCapture'
import { SuitesScreen } from './screens/Suites'
import { HelpScreen } from './screens/Help'
import { Tour } from './components/Tour'
import { Onboarding } from './components/Onboarding'
import { Sidebar } from './components/Sidebar'
import { TooltipProvider } from './components/ui'
import { api } from './lib/api'
import { StoreProvider, useAppearance, useStore } from './lib/store'
import { DefectsScreen } from './screens/Defects'
import { HomeScreen } from './screens/Home'
import { RecorderBar } from './screens/RecorderBar'
import { ReportsScreen } from './screens/Reports'
import { SessionScreen } from './screens/Session'
import { SessionsScreen } from './screens/Sessions'
import { SettingsScreen } from './screens/Settings'

function Shell() {
  const { settings } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const [palette, setPalette] = useState(false)
  const [newSession, setNewSession] = useState<{ open: boolean; prefill?: NewSessionPrefill }>({ open: false })

  useEffect(() => api.on('nav', (route) => navigate(route as string)), [navigate])
  useEffect(
    () =>
      api.on('notice', (n) => {
        const { kind, text } = n as { kind: 'success' | 'error' | 'warning' | 'info'; text: string }
        toast[kind](text)
      }),
    [],
  )
  // tracewise://start?url=…&story=… lands on /?new=1&…
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    if (params.get('new') !== '1') return
    setNewSession({
      open: true,
      prefill: {
        url: params.get('url') ?? undefined,
        title: params.get('title') ?? undefined,
        story: params.get('story') ?? undefined,
        storyUrl: params.get('storyUrl') ?? undefined,
        environment: params.get('environment') ?? undefined,
        build: params.get('build') ?? undefined,
        type: (params.get('type') as NewSessionPrefill['type']) ?? undefined,
      },
    })
    navigate('/', { replace: true })
  }, [location.search, navigate])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setNewSession({ open: true })
      } else if (mod && e.key === ',') {
        e.preventDefault()
        navigate('/settings')
      } else if (e.key === 'F1') {
        e.preventDefault()
        navigate('/help')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  const openNew = (url?: string) => setNewSession({ open: true, prefill: url ? { url } : undefined })

  return (
    <div className="flex h-full">
      <Sidebar onNewSession={() => openNew()} onSearch={() => setPalette(true)} />
      <main className="relative flex min-w-0 flex-1 flex-col bg-bg [[data-platform=darwin]_&]:bg-panel">
        <AppBanners />
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={location.pathname.split('/').slice(0, 2).join('/')}
            className="flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Routes location={location}>
              <Route path="/" element={<HomeScreen onNewSession={openNew} />} />
              <Route path="/sessions" element={<SessionsScreen onNewSession={openNew} />} />
              <Route path="/session/:id" element={<SessionScreen />} />
              <Route path="/defects" element={<DefectsScreen />} />
              <Route path="/reports" element={<ReportsScreen />} />
              <Route path="/suites" element={<SuitesScreen />} />
              <Route path="/settings/:section?" element={<SettingsScreen />} />
              <Route path="/help/:id?" element={<HelpScreen />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
      <CommandPalette open={palette} onOpenChange={setPalette} onNewSession={() => openNew()} />
      <NewSessionDialog open={newSession.open} prefill={newSession.prefill} onOpenChange={(open) => setNewSession({ open })} />
      {settings && !settings.onboarded && <Onboarding onStart={(url) => openNew(url)} />}
      <Tour />
    </div>
  )
}

function Root() {
  const { settings } = useStore()
  useAppearance(settings)
  const isBar = window.location.hash.startsWith('#/recorder')
  if (window.location.hash.startsWith('#/screen-capture')) return <ScreenCapture />
  return (
    <TooltipProvider>
      {isBar ? (
        <RecorderBar />
      ) : (
        <HashRouter>
          <Shell />
        </HashRouter>
      )}
      {!isBar && <Toaster position="bottom-right" theme={document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'} toastOptions={{ className: 'font-sans text-[13px]' }} />}
    </TooltipProvider>
  )
}

export function App() {
  return (
    <StoreProvider>
      <Root />
    </StoreProvider>
  )
}
