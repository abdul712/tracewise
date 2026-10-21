import { useState } from 'react'
import { toast } from 'sonner'
import { Check, ExternalLink, KeyRound } from 'lucide-react'
import { EDITION_LABEL, FEATURES, PLANS, PRICING_URL } from '@shared/editions'
import type { Edition } from '@shared/types'
import { Badge, Button, Card, Field, Input } from '@/components/ui'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import { cn, errorMessage, relativeTime } from '@/lib/utils'
import { Row, Section } from './shared'

const COMPARE: { edition: Edition; items: string[] }[] = [
  { edition: 'community', items: ['Recorder, embedded mode, step capture', 'Console, network, visual and accessibility checks', 'AI defects with any provider', 'Jira, GitHub Issues, Linear', 'Test cases, PDF/HTML report, Playwright script', 'Plugin SDK, CLI, MCP server'] },
  { edition: 'pro', items: ['Video, instant replay, voice notes, screen mode', 'Duplicate detection', 'Page objects, replay verification, regression suites', 'Cypress and Selenium output, pull requests', 'Word, Excel, CSV, email exports', 'Xray, Zephyr, TestRail, qTest, Testmo, Qase', 'More trackers and observability links'] },
  { edition: 'team', items: ['Shared workspaces, templates and prompts', 'Dashboards and story coverage', 'Two-way tracker sync', 'Slack, Teams, Confluence, Notion, SharePoint', 'Roles, session sharing, guest portal'] },
  { edition: 'enterprise', items: ['SSO (SAML, OIDC)', 'Audit log and admin policy lock', 'On-premises update server', 'Self-healing scripts and fix verification'] },
]

export function LicenseSection() {
  const { license, setLicense } = useStore()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (name: string, fn: () => Promise<typeof license>, ok: string) => {
    setBusy(name)
    try {
      const l = await fn()
      if (l) setLicense(l)
      toast.success(ok)
      setKey('')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  if (!license) return null
  return (
    <>
      <Section title="License">
        <Card className="divide-y divide-line">
          <Row label="Edition" hint={license.message}>
            <Badge tone={license.status === 'active' || license.status === 'dev' || license.status === 'trial' ? 'accent' : license.status === 'none' ? 'neutral' : 'warn'}>
              {EDITION_LABEL[license.edition]} · {license.status}
            </Badge>
          </Row>
          {license.email && (
            <Row label="Licensed to" hint={license.seats ? `${license.seats} seat${license.seats === 1 ? '' : 's'}` : undefined}>
              <span className="text-[13px]">{license.email}</span>
            </Row>
          )}
          {license.expiresAt && (
            <Row label="Renews or expires">
              <span className="text-[13px]">{new Date(license.expiresAt).toLocaleDateString()}</span>
            </Row>
          )}
          {license.lastValidatedAt && (
            <Row label="Last checked online" hint="Tracewise works offline for 7 days, then switches to read-only until it can check the license.">
              <span className="text-[13px]">{relativeTime(license.lastValidatedAt)}</span>
            </Row>
          )}
          <Row label="This computer" hint="Anonymous machine id used for activation limits.">
            <span className="font-mono text-[11.5px] text-muted">{license.machineId.slice(0, 16)}</span>
          </Row>
        </Card>
      </Section>
      <Section title={license.build === 'community' ? 'Get Tracewise Pro' : license.key ? 'Manage license' : 'Activate'}>
        <Card className="flex flex-col gap-3 p-4">
          {license.build === 'community' ? (
            <>
              <p className="text-[12.5px] leading-relaxed text-muted">
                You use the free, open-source Community build. Paid features come with the Tracewise Pro app: buy a plan, download Pro, and install it over this app. Your sessions and settings stay.
              </p>
              <div>
                <Button variant="primary" onClick={() => void api.app.openExternal(PRICING_URL)}>
                  See plans <ExternalLink />
                </Button>
              </div>
            </>
          ) : license.key ? (
            <div className="flex gap-2">
              <Button loading={busy === 'refresh'} onClick={() => void act('refresh', () => api.license.refresh(), 'License checked')}>
                Check now
              </Button>
              <Button
                variant="ghost"
                loading={busy === 'deactivate'}
                onClick={() => {
                  if (window.confirm('Deactivate this computer? You can activate the key on another computer.')) void act('deactivate', () => api.license.deactivate(), 'This computer was deactivated')
                }}
              >
                Deactivate this computer
              </Button>
            </div>
          ) : (
            <>
              <Field label="License key" htmlFor="lic-key" hint="Paste the key from your purchase email. It starts with TW1.">
                <Input id="lic-key" value={key} onChange={(e) => setKey(e.target.value)} className="font-mono text-[12px]" placeholder="TW1.…" />
              </Field>
              <div className="flex gap-2">
                <Button variant="primary" loading={busy === 'activate'} disabled={!key.trim()} onClick={() => void act('activate', () => api.license.activate(key), 'License activated')}>
                  <KeyRound /> Activate
                </Button>
                {license.status === 'none' && (
                  <Button loading={busy === 'trial'} onClick={() => void act('trial', () => api.license.startTrial(), 'Your 14-day Pro trial has started')}>
                    Start 14-day Pro trial
                  </Button>
                )}
              </div>
            </>
          )}
        </Card>
      </Section>
      <Section title="Editions" description="Community stays fully usable on its own. Features never move from free to paid once released.">
        <div className="grid gap-3 lg:grid-cols-2">
          {COMPARE.map((c) => (
            <Card key={c.edition} className={cn('p-4', license.edition === c.edition && 'border-accent')}>
              <div className="flex items-center gap-2 text-[14px] font-semibold">
                {EDITION_LABEL[c.edition]}
                {license.edition === c.edition && <Badge tone="accent">Current</Badge>}
              </div>
              <div className="text-[12.5px] font-medium">{PLANS[c.edition].price}</div>
              <div className="mb-2 text-[11.5px] text-muted">{PLANS[c.edition].note}</div>
              <ul className="flex flex-col gap-1 text-[12.5px]">
                {c.items.map((i) => (
                  <li key={i} className="flex gap-1.5">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-pass" /> {i}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
        <p className="mt-3 text-[11.5px] text-subtle">{Object.keys(FEATURES).length} paid features in total.</p>
      </Section>
    </>
  )
}
