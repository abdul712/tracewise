import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { DeepPartial } from '@shared/api'
import { hasFeature, type Feature } from '@shared/editions'
import type { LicenseInfo, Policy, RecorderState, Settings } from '@shared/types'
import { api } from './api'
import { setLocale } from '@/i18n'

interface Store {
  license: LicenseInfo | null
  policy: Policy | null
  permissions: Record<string, boolean>
  setLicense(l: LicenseInfo): void
  settings: Settings | null
  update(patch: DeepPartial<Settings>): Promise<Settings>
  reload(): Promise<void>
  recorder: RecorderState
}

const idle: RecorderState = { sessionId: null, status: 'idle', startedAt: null, pausedMs: 0, stepCount: 0, errorCount: 0, assertMode: false }
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [recorder, setRecorder] = useState<RecorderState>(idle)
  const [license, setLicense] = useState<LicenseInfo | null>(null)
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [permissions, setPermissions] = useState<Record<string, boolean>>({ fileDefects: true, editTemplates: true, manageKeys: true, manageProjects: true })

  const reload = useCallback(async () => {
    const s = await api.settings.get()
    setLocale(s.language || navigator.language)
    setSettings(s)
  }, [])
  const update = useCallback(async (patch: DeepPartial<Settings>) => {
    const next = await api.settings.update(patch)
    setSettings(next)
    return next
  }, [])

  useEffect(() => {
    void reload()
    void api.recorder.state().then(setRecorder)
    void api.license.info().then(setLicense)
    void api.settings.policy().then(setPolicy)
    void api.team.permissions().then(setPermissions)
    const offLicense = api.on('license:changed', (l) => setLicense(l as LicenseInfo))
    const offSettings = api.on('settings:changed', (s) => {
      setSettings(s as Settings)
      void api.team.permissions().then(setPermissions)
    })
    const offRecorder = api.on('recorder:state', (s) => setRecorder(s as RecorderState))
    return () => {
      offSettings()
      offRecorder()
      offLicense()
    }
  }, [reload])

  return <Ctx.Provider value={{ settings, update, reload, recorder, license, policy, permissions, setLicense }}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useStore outside StoreProvider')
  return ctx
}

/** Whether the current license unlocks a feature. */
export function useFeature(feature: Feature): boolean {
  const { license } = useStore()
  return license ? hasFeature(license, feature) : true
}

/** Apply theme, accent, density and font scale to the document. */
export function useAppearance(settings: Settings | null) {
  useEffect(() => {
    if (!settings) return
    const root = document.documentElement
    const apply = () => {
      const pref = settings.appearance.theme
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
      const theme = pref === 'system' ? (dark ? 'dark' : 'light') : pref
      root.dataset.theme = theme
      root.dataset.density = settings.appearance.density
      root.style.setProperty('--accent', settings.appearance.accent)
      root.style.setProperty('--font-scale', String(settings.appearance.fontScale))
    }
    apply()
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings])
}

export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs, active])
  return now
}
