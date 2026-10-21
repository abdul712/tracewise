import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Download, Lock, PackageOpen, Plus, X } from 'lucide-react'
import type { AuditEntry } from '@shared/types'
import { Gate } from '@/components/Gate'
import { Badge, Button, Card, Input, Textarea } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { relativeTime } from '@/lib/utils'
import { Row, Section } from './shared'

export function EnterpriseSection() {
  const { settings, update, policy } = useStore()
  const e = settings!.enterprise
  const [cert, setCert] = useState('')
  const [audit, setAudit] = useState<AuditEntry[] | null>(null)
  const locked = (k: string) => (policy && k in policy ? <Lock className="size-3.5 text-subtle" aria-label="Locked by policy" /> : null)

  useEffect(() => {
    api.platform.audit(30).then(setAudit, () => setAudit(null))
  }, [])

  return (
    <>
      <Section title="Network" description="Route every outbound call (AI, trackers, updates, licensing) and recorded browsers through a proxy.">
        <Card className="divide-y divide-line">
          <Row label="Proxy" hint="http://proxy.acme.com:8080">
            {locked('proxy')}
            <Input value={e.proxy} onChange={(ev) => void update({ enterprise: { proxy: ev.target.value } })} className="w-72" disabled={policy?.proxy !== undefined} placeholder="No proxy" />
          </Row>
          <Row label="Bypass list">
            <Input value={e.proxyBypass} onChange={(ev) => void update({ enterprise: { proxyBypass: ev.target.value } })} className="w-72" />
          </Row>
          <div className="px-4 py-3">
            <div className="mb-1.5 text-[13px]">Extra CA certificates</div>
            <p className="mb-2 text-[12px] text-muted">PEM files for TLS inspection or internal certificate authorities.</p>
            {e.caCertPaths.map((p) => (
              <div key={p} className="mb-1 flex items-center gap-2 font-mono text-[12px]">
                <span className="flex-1 truncate">{p}</span>
                <Button size="icon-sm" variant="ghost" aria-label="Remove certificate" onClick={() => void update({ enterprise: { caCertPaths: e.caCertPaths.filter((x) => x !== p) } })}>
                  <X />
                </Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Input value={cert} onChange={(ev) => setCert(ev.target.value)} placeholder="/etc/ssl/certs/acme-root.pem" />
              <Button disabled={!cert.trim()} onClick={() => void update({ enterprise: { caCertPaths: [...e.caCertPaths, cert.trim()] } }).then(() => setCert(''))}>
                <Plus /> Add
              </Button>
            </div>
          </div>
        </Card>
      </Section>

      <Section title="Data retention">
        <Card className="divide-y divide-line">
          <Row label="Delete sessions after" hint="Sessions, screenshots, video and logs are securely deleted (overwritten, then removed). 0 keeps everything.">
            {locked('retentionDays')}
            <Input type="number" min={0} value={e.retentionDays} onChange={(ev) => void update({ enterprise: { retentionDays: Math.max(0, Number(ev.target.value)) } })} className="w-20" disabled={policy?.retentionDays !== undefined} />
            <span className="text-[12.5px] text-muted">days</span>
          </Row>
        </Card>
      </Section>

      <Gate feature="onPremUpdates" inline title="On-premises updates are in Enterprise">
        <Section title="Updates" description="Point updates at an internal mirror, or install an offline package copied in by IT.">
          <Card className="divide-y divide-line">
            <Row label="Update server" hint="A folder served over HTTPS with latest.yml and installers (electron-builder generic provider).">
              {locked('updateServerUrl')}
              <Input value={e.updateServerUrl} onChange={(ev) => void update({ enterprise: { updateServerUrl: ev.target.value } })} className="w-72" disabled={policy?.updateServerUrl !== undefined} placeholder="https://updates.acme.com/tracewise" />
            </Row>
            <Row label="Offline update package">
              <Button size="sm" onClick={() => void api.platform.installOfflineUpdate()}>
                <PackageOpen /> Install from file
              </Button>
            </Row>
          </Card>
        </Section>
      </Gate>

      <Section title="Admin policy" description="IT can push a policy.json to lock settings for everyone on this machine. See docs/enterprise.md.">
        {policy ? (
          <Card className="p-4">
            <div className="mb-2 flex items-center gap-2 text-[13px]">
              <Badge tone="accent">
                <Lock className="size-3" /> Policy active
              </Badge>
              <span className="truncate font-mono text-[11.5px] text-muted">{policy.source}</span>
            </div>
            <Textarea readOnly value={JSON.stringify({ ...policy, source: undefined }, null, 2)} rows={8} className="font-mono text-[11.5px]" />
          </Card>
        ) : (
          <p className="text-[12.5px] text-muted">No policy installed.</p>
        )}
      </Section>

      <Gate feature="audit" inline title="The audit log is in Enterprise" body="Who exported, filed or shared what, and where, for SOC 2 and ISO 27001 audits.">
        <Section
          title="Audit log"
          description="Last 30 days. Signed-in team members also send entries to the team server."
          action={
            <Button size="sm" onClick={() => void api.platform.exportAudit().then((p) => p && toast.success('Audit log exported', { description: p }))}>
              <Download /> Export CSV
            </Button>
          }
        >
          <Card className="max-h-[420px] divide-y divide-line overflow-y-auto">
            {audit?.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted">No entries yet.</p>}
            {audit?.map((a) => (
              <div key={a.id} className="flex gap-3 px-4 py-2 text-[12px]">
                <span className="w-24 shrink-0 text-subtle">{relativeTime(a.at)}</span>
                <span className="w-36 shrink-0 font-mono text-[11.5px]">{a.action}</span>
                <span className="min-w-0 flex-1 truncate">{a.target}</span>
                <span className="w-44 shrink-0 truncate text-muted">{a.actor}</span>
              </div>
            ))}
          </Card>
        </Section>
      </Gate>
    </>
  )
}
