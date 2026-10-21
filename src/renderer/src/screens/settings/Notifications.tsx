import { useState } from 'react'
import { toast } from 'sonner'
import { KeyRound, Plus, Send, Trash2 } from 'lucide-react'
import type { MessagingKind, NotifyEvent, Webhook } from '@shared/types'
import { Gate } from '@/components/Gate'
import { Badge, Button, Card, Dialog, Field, Input, Switch } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { errorMessage } from '@/lib/utils'
import { Section } from './shared'

const EVENTS: { id: NotifyEvent; label: string }[] = [
  { id: 'session.ended', label: 'Session ended' },
  { id: 'defect.filed', label: 'Defect filed' },
  { id: 'run.finished', label: 'Replay or suite finished' },
  { id: 'verification.finished', label: 'Fix verification finished' },
]
const CHANNELS: { id: MessagingKind; label: string }[] = [
  { id: 'slack', label: 'Slack' },
  { id: 'teams', label: 'Teams' },
  { id: 'email', label: 'Email' },
]

export function NotificationsSection() {
  const { settings, update } = useStore()
  const n = settings!.notifications
  const toggle = (ch: MessagingKind, ev: NotifyEvent, on: boolean) => void update({ notifications: { ...n, [ch]: on ? [...n[ch], ev] : n[ch].filter((x) => x !== ev) } })
  return (
    <>
      <Gate feature="messaging" title="Slack and Teams notifications are in Tracewise Team">
        <Section title="Notifications" description="Choose which events post to each connected channel. Connect Slack, Teams or Email in Settings → Integrations.">
          <Card className="overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] text-subtle uppercase">
                  <th className="px-4 py-2 font-medium">Event</th>
                  {CHANNELS.map((c) => (
                    <th key={c.id} className="px-4 py-2 font-medium">
                      {c.label} {settings!.integrations[c.id]?.enabled ? '' : <Badge>Off</Badge>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {EVENTS.map((e) => (
                  <tr key={e.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2.5">{e.label}</td>
                    {CHANNELS.map((c) => (
                      <td key={c.id} className="px-4 py-2.5">
                        <Switch checked={n[c.id].includes(e.id)} label={`${c.label}: ${e.label}`} onCheckedChange={(v) => toggle(c.id, e.id, v)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </Section>
      </Gate>
      <WebhooksSection />
    </>
  )
}

function WebhooksSection() {
  const { settings, update } = useStore()
  const hooks = settings!.webhooks
  const [editing, setEditing] = useState<Webhook | null>(null)
  const [secret, setSecret] = useState('')
  const save = async (w: Webhook) => {
    await update({ webhooks: hooks.some((x) => x.id === w.id) ? hooks.map((x) => (x.id === w.id ? w : x)) : [...hooks, w] })
    if (secret) await api.platform.webhookSecret(w.id, secret)
    setSecret('')
    setEditing(null)
  }
  return (
    <Section
      title="Outbound webhooks"
      description="POST a JSON event to your systems. With a secret, each request carries an X-Tracewise-Signature header (HMAC-SHA256 of the body)."
      action={
        <Button size="sm" variant="primary" onClick={() => setEditing({ id: crypto.randomUUID(), url: '', events: ['*'], enabled: true, hasSecret: false })}>
          <Plus /> Add webhook
        </Button>
      }
    >
      <Card className="divide-y divide-line">
        {hooks.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No webhooks. Events: session.started, session.ended, step.failed, defect.filed, run.finished, verification.finished, export.created.</p>}
        {hooks.map((w) => (
          <div key={w.id} className="flex items-center gap-3 px-4 py-3">
            <Switch checked={w.enabled} label="Enabled" onCheckedChange={(enabled) => void update({ webhooks: hooks.map((x) => (x.id === w.id ? { ...x, enabled } : x)) })} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[12.5px]">{w.url}</div>
              <div className="text-[11.5px] text-muted">
                {(w.events as string[]).join(', ')}
                {w.hasSecret && (
                  <span className="ml-2 inline-flex items-center gap-1">
                    <KeyRound className="size-3" /> signed
                  </span>
                )}
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => void api.platform.testWebhook(w.id).then((code) => (code && code < 400 ? toast.success(`Delivered (HTTP ${code})`) : toast.error(code ? `Receiver returned HTTP ${code}` : 'Could not reach the URL')), (e) => toast.error(errorMessage(e)))}
            >
              <Send /> Test
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(w)}>
              Edit
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Delete webhook" onClick={() => void update({ webhooks: hooks.filter((x) => x.id !== w.id) }).then(() => api.platform.webhookSecret(w.id, null))}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </Card>
      {editing && (
        <Dialog open onOpenChange={(v) => !v && setEditing(null)} title="Webhook" footer={<Button variant="primary" disabled={!/^https?:\/\//.test(editing.url)} onClick={() => void save(editing)}>Save</Button>}>
          <div className="flex flex-col gap-3">
            <Field label="URL" htmlFor="wh-url">
              <Input id="wh-url" value={editing.url} onChange={(e) => setEditing({ ...editing, url: e.target.value })} placeholder="https://hooks.acme.com/tracewise" />
            </Field>
            <Field label="Events" htmlFor="wh-events" hint="Comma-separated, or * for everything">
              <Input id="wh-events" value={(editing.events as string[]).join(', ')} onChange={(e) => setEditing({ ...editing, events: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) as Webhook['events'] })} />
            </Field>
            <Field label="Signing secret" htmlFor="wh-secret" hint={editing.hasSecret ? 'Stored. Leave blank to keep it.' : 'Optional'}>
              <Input id="wh-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} />
            </Field>
          </div>
        </Dialog>
      )}
    </Section>
  )
}
