import { app } from 'electron'
import { getSettings } from './settings'

let started = false

/**
 * Opt-in crash reporting (Sentry). Stack traces only: breadcrumbs, request data,
 * user data and local variables are stripped before sending.
 */
export async function initCrashReporting() {
  const dsn = import.meta.env.MAIN_VITE_SENTRY_DSN
  if (started || !dsn || !app.isPackaged || !getSettings().privacy.crashReports) return
  started = true
  const Sentry = await import('@sentry/electron/main')
  Sentry.init({
    dsn,
    release: `tracewise@${app.getVersion()}`,
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      delete event.request
      delete event.user
      delete event.extra
      delete event.contexts?.state
      for (const ex of event.exception?.values ?? []) for (const f of ex.stacktrace?.frames ?? []) delete f.vars
      return event
    },
  })
}
