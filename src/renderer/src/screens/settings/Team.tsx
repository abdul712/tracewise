import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { CloudDownload, CloudUpload, LogOut, UserPlus } from 'lucide-react'
import type { Role } from '@shared/types'
import { Gate } from '@/components/Gate'
import { Badge, Button, Card, Field, Input, Select } from '@/components/ui'
import { api } from '@/lib/api'
import { useFeature, useStore } from '@/lib/store'
import { errorMessage } from '@/lib/utils'
import { Row, Section } from './shared'

export function TeamSection() {
  const { settings, update, policy } = useStore()
  const sso = useFeature('sso')
  const t = settings!.team
  const [server, setServer] = useState(t.serverUrl)
  const [mode, setMode] = useState<'signin' | 'register'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [workspace, setWorkspace] = useState('')
  const [invite, setInvite] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [members, setMembers] = useState<{ id: string; name: string; email: string; role: Role }[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('tester')

  useEffect(() => {
    if (t.user) api.team.members().then(setMembers, () => setMembers([]))
  }, [t.user])

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try {
      await fn()
      toast.success(ok)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Gate feature="teamWorkspace" title="Team workspaces are in Tracewise Team" body="Share projects, templates, prompts and masking rules; give people roles; share sessions and collect guest reports through your own team server.">
      <Section title="Team server" description="A self-hosted Tracewise Team server (see server/README.md). It stores shared settings, shared sessions, guest reports and the audit log.">
        <Card className="divide-y divide-line">
          <Row label="Server URL" hint={policy?.teamServerUrl ? 'Set by your administrator' : undefined}>
            <Input value={server} onChange={(e) => setServer(e.target.value)} onBlur={() => server !== t.serverUrl && void update({ team: { serverUrl: server.trim() } })} placeholder="https://tracewise.acme.com" className="w-72" disabled={Boolean(policy?.teamServerUrl)} />
          </Row>
          {t.user && (
            <Row label={`Signed in as ${t.user.name}`} hint={t.user.email}>
              <Badge tone="accent" className="capitalize">
                {t.user.role}
              </Badge>
              <Button size="sm" variant="ghost" onClick={() => void run('out', () => api.team.signOut(), 'Signed out')}>
                <LogOut /> Sign out
              </Button>
            </Row>
          )}
        </Card>
      </Section>

      {!t.user && t.serverUrl && (
        <Section title={mode === 'signin' ? 'Sign in' : 'Create an account'}>
          <Card className="flex flex-col gap-3 p-4">
            {mode === 'register' && (
              <Field label="Name" htmlFor="tm-name">
                <Input id="tm-name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Email" htmlFor="tm-email">
                <Input id="tm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password" htmlFor="tm-pass">
                <Input id="tm-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            </div>
            {mode === 'register' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="New workspace name" htmlFor="tm-ws" hint="Only for the first admin">
                  <Input id="tm-ws" value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="Acme QA" />
                </Field>
                <Field label="Or invite code" htmlFor="tm-inv">
                  <Input id="tm-inv" value={invite} onChange={(e) => setInvite(e.target.value)} />
                </Field>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {mode === 'signin' ? (
                <Button variant="primary" loading={busy === 'in'} disabled={!email || !password} onClick={() => void run('in', () => api.team.signIn(email, password), 'Signed in')}>
                  Sign in
                </Button>
              ) : (
                <Button variant="primary" loading={busy === 'reg'} disabled={!email || !password || !name || (!workspace && !invite)} onClick={() => void run('reg', () => api.team.register({ email, password, name, workspace: workspace || undefined, invite: invite || undefined }), 'Account created')}>
                  Create account
                </Button>
              )}
              <Button variant="ghost" onClick={() => setMode(mode === 'signin' ? 'register' : 'signin')}>
                {mode === 'signin' ? 'Create an account or accept an invite' : 'I already have an account'}
              </Button>
            </div>
            <div className="border-t border-line pt-3">
              <div className="mb-1.5 text-[12px] font-medium text-muted">Single sign-on</div>
              <div className="flex gap-2">
                <Input value={workspace} onChange={(e) => setWorkspace(e.target.value)} placeholder="Workspace (e.g. acme-qa)" className="w-60" aria-label="Workspace for SSO" />
                <Button disabled={!sso || !workspace} onClick={() => void run('sso', () => api.team.signInSso(workspace), 'Continue in your browser')}>
                  Sign in with SSO {!sso && <Badge tone="accent">Enterprise</Badge>}
                </Button>
              </div>
            </div>
          </Card>
        </Section>
      )}

      {t.user && (
        <>
          <Section title="Shared configuration" description="Projects, defect templates, report branding, prompts and masking rules are shared across the workspace.">
            <div className="flex gap-2">
              <Button loading={busy === 'pull'} onClick={() => void run('pull', () => api.team.pull(), 'Pulled the shared configuration')}>
                <CloudDownload /> Pull from team
              </Button>
              <Button loading={busy === 'push'} disabled={t.user.role === 'tester'} onClick={() => void run('push', () => api.team.push(), 'Pushed your configuration to the team')}>
                <CloudUpload /> Push to team
              </Button>
            </div>
          </Section>
          <Section title="Members and roles" description="Testers record and file defects. Leads also edit templates and projects. Admins also manage keys and members.">
            <Card className="divide-y divide-line">
              {members.map((m) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px]">{m.name}</div>
                    <div className="text-[11.5px] text-muted">{m.email}</div>
                  </div>
                  <Select
                    value={m.role}
                    disabled={t.user!.role !== 'admin' || m.id === t.user!.id}
                    onChange={(e) => void api.team.setRole(m.id, e.target.value as Role).then(() => api.team.members().then(setMembers), (err) => toast.error(errorMessage(err)))}
                    className="w-28"
                    aria-label={`Role for ${m.name}`}
                  >
                    <option value="tester">Tester</option>
                    <option value="lead">Lead</option>
                    <option value="admin">Admin</option>
                  </Select>
                </div>
              ))}
              {t.user.role === 'admin' && (
                <div className="flex gap-2 px-4 py-3">
                  <Input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="new.tester@acme.com" aria-label="Invite email" />
                  <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} className="w-28" aria-label="Invite role">
                    <option value="tester">Tester</option>
                    <option value="lead">Lead</option>
                    <option value="admin">Admin</option>
                  </Select>
                  <Button
                    disabled={!inviteEmail}
                    onClick={() =>
                      void api.team.invite(inviteEmail, inviteRole).then(
                        (r) => {
                          void navigator.clipboard.writeText(r.inviteUrl)
                          toast.success('Invite link copied', { description: r.inviteUrl })
                          setInviteEmail('')
                        },
                        (err) => toast.error(errorMessage(err)),
                      )
                    }
                  >
                    <UserPlus /> Invite
                  </Button>
                </div>
              )}
            </Card>
          </Section>
        </>
      )}
    </Gate>
  )
}
