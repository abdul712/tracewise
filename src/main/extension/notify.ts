import { Notification } from 'electron'
import type { MessagingKind, NotifyEvent } from '@shared/types'
import { bus } from '@main/events'
import { broadcastNotice, type Notice } from './integrations/messaging'
import { can } from '@main/license'
import * as db from '@main/db'
import { getSettings } from '@main/settings'

function channels(event: NotifyEvent): MessagingKind[] {
  const n = getSettings().notifications
  return (Object.keys(n) as MessagingKind[]).filter((ch) => n[ch].includes(event))
}

async function send(event: NotifyEvent, notice: Notice) {
  if (!can('messaging')) return
  const errors = await broadcastNotice(channels(event), notice)
  for (const e of errors) console.warn(`Notification failed: ${e}`)
}

/** Slack, Teams and email notifications, plus desktop notifications for background results. */
export function startNotifications() {
  bus.onEvent('session.ended', (s) => {
    const facts: [string, string][] = [
      ['Steps', String(s.stepCount ?? 0)],
      ['Failures', String(s.failureCount ?? 0)],
      ...(s.environment ? [['Environment', s.environment] as [string, string]] : []),
      ...(s.build ? [['Build', s.build] as [string, string]] : []),
      ...(s.tester ? [['Tester', s.tester] as [string, string]] : []),
    ]
    void send('session.ended', { title: `Session ended: ${s.title}`, text: s.summary ?? `${s.stepCount ?? 0} steps recorded, ${s.failureCount ?? 0} failed.`, facts, tone: (s.failureCount ?? 0) > 0 ? 'bad' : 'good' })
  })
  bus.onEvent('defect.filed', (d) => {
    void send('defect.filed', { title: `Defect filed: ${d.trackerKey}`, text: d.title, url: d.trackerUrl, facts: [['Severity', d.severity]], tone: ['blocker', 'critical'].includes(d.severity) ? 'bad' : 'neutral' })
  })
  bus.onEvent('run.finished', (r) => {
    const name = r.kind === 'suite' ? (db.suites.get(r.suiteId ?? '')?.name ?? 'Suite') : (db.sessions.get(r.sessionId ?? '')?.title ?? 'Replay')
    const tone = r.status === 'passed' ? 'good' : 'bad'
    const text = r.kind === 'suite' ? `${r.children?.length ?? 0} sessions replayed: ${r.status}.` : `Replay ${r.status}${r.flakySteps.length ? `, ${r.flakySteps.length} flaky steps` : ''}.`
    void send('run.finished', { title: `${r.kind === 'suite' ? 'Suite' : 'Replay'}: ${name}`, text, tone })
    if (r.kind === 'suite' && Notification.isSupported()) new Notification({ title: `Suite ${r.status}: ${name}`, body: text }).show()
  })
  bus.onEvent('verification.finished', ({ defect, run }) => {
    const ok = run.status === 'passed'
    void send('verification.finished', { title: `Fix ${ok ? 'verified' : 'not verified'}: ${defect.trackerKey}`, text: defect.title, url: defect.trackerUrl, tone: ok ? 'good' : 'bad' })
    if (Notification.isSupported()) new Notification({ title: `Fix ${ok ? 'verified' : 'still failing'}: ${defect.trackerKey}`, body: defect.title }).show()
  })
}
