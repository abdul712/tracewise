import { randomUUID } from 'node:crypto'
import { shell } from 'electron'
import { redactDeep } from '@shared/redact'
import { buildTestCases } from '@shared/testcases'
import type { DefectTemplate, ID, Project, PromptTemplate, Role, Session, Settings, Step, StepComment } from '@shared/types'
import { record, setAuditForwarder } from '@main/audit'
import * as db from '@main/db'
import { requireFeature } from '@main/license'
import { readMedia, storeMedia } from '@main/media'
import { getSecret, removeSecret, setSecret } from '@main/secrets'
import { getSettings, updateSettings } from '@main/settings'

const TOKEN = 'team:token'

export type Permission = 'fileDefects' | 'editTemplates' | 'manageKeys' | 'manageProjects'

/** Default role permissions; the workspace admin can override them on the server. */
export const DEFAULT_PERMISSIONS: Record<Permission, Role[]> = {
  fileDefects: ['tester', 'lead', 'admin'],
  editTemplates: ['lead', 'admin'],
  manageKeys: ['admin'],
  manageProjects: ['lead', 'admin'],
}

let permissions: Record<Permission, Role[]> = DEFAULT_PERMISSIONS

function server(): string {
  const url = getSettings().team.serverUrl.replace(/\/+$/, '')
  if (!url) throw new Error('Set the team server URL in Settings → Team first.')
  return url
}

async function api<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.headers as Record<string, string>) }
  if (auth) {
    const token = getSecret(TOKEN)
    if (!token) throw new Error('Sign in to your team first.')
    headers.authorization = `Bearer ${token}`
  }
  const res = await fetch(`${server()}${path}`, { ...init, headers, signal: AbortSignal.timeout(30_000) })
  const text = await res.text()
  const body = text ? (JSON.parse(text) as T & { error?: string }) : ({} as T & { error?: string })
  if (res.status === 401 && auth) {
    removeSecret(TOKEN)
    updateSettings({ team: { user: null } })
  }
  if (!res.ok) throw new Error(body.error ?? `Team server returned ${res.status}`)
  return body
}

interface MeResponse {
  user: { id: string; name: string; email: string; role: Role }
  workspace: { id: string; name: string; slug: string }
}

async function finishSignIn(token: string) {
  setSecret(TOKEN, token)
  const me = await api<MeResponse>('/api/me')
  updateSettings({ team: { user: me.user, workspaceId: me.workspace.id } })
  record('team.signin', me.workspace.name, me.user.email)
  await pullConfig().catch(() => undefined)
  return me
}

export async function signIn(email: string, password: string) {
  const r = await api<{ token: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, false)
  return finishSignIn(r.token)
}

/** Register the first admin (creates the workspace) or accept an invite. */
export async function register(input: { email: string; password: string; name: string; workspace?: string; invite?: string }) {
  const r = await api<{ token: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify(input) }, false)
  return finishSignIn(r.token)
}

/** SSO (OIDC or SAML, configured on the server) through the system browser; returns via tracewise://auth. */
export async function signInSso(workspaceSlug: string) {
  requireFeature('sso')
  const state = randomUUID()
  pendingSso = state
  await shell.openExternal(`${server()}/api/auth/sso/start?workspace=${encodeURIComponent(workspaceSlug)}&state=${state}&redirect=${encodeURIComponent('tracewise://auth')}`)
}

let pendingSso: string | null = null

export async function completeSso(url: URL) {
  const token = url.searchParams.get('token')
  const state = url.searchParams.get('state')
  if (!token || !state || state !== pendingSso) throw new Error('The sign-in link was not started from this app.')
  pendingSso = null
  return finishSignIn(token)
}

export function signOut() {
  removeSecret(TOKEN)
  updateSettings({ team: { user: null, workspaceId: '' } })
}

export function signedIn(): boolean {
  return Boolean(getSettings().team.user && getSecret(TOKEN))
}

export function can(permission: Permission): boolean {
  const user = getSettings().team.user
  if (!user) return true // personal use: no roles
  return permissions[permission].includes(user.role)
}

export function requirePermission(permission: Permission) {
  if (!can(permission)) throw new Error(`Your role (${getSettings().team.user?.role}) cannot do this. Ask a workspace admin.`)
}

// ---------- Shared workspace config ----------

interface SharedConfig {
  projects?: Project[]
  templates?: { defects: DefectTemplate[]; defaultDefect: ID | null; report?: Settings['templates']['report'] }
  prompts?: Settings['ai']['prompts']
  permissions?: Record<Permission, Role[]>
  masking?: Settings['masking']
}

/** Pull projects, templates, prompts, masking rules and permissions shared by the workspace. */
export async function pullConfig() {
  if (!signedIn()) return null
  const cfg = await api<SharedConfig>('/api/workspace/config')
  if (cfg.permissions) permissions = { ...DEFAULT_PERMISSIONS, ...cfg.permissions }
  for (const p of cfg.projects ?? []) db.projects.save(p)
  const s = getSettings()
  updateSettings({
    ...(cfg.templates ? { templates: { ...s.templates, ...cfg.templates } } : {}),
    ...(cfg.prompts ? { ai: { prompts: cfg.prompts } } : {}),
    ...(cfg.masking ? { masking: cfg.masking } : {}),
  })
  return cfg
}

export async function pushConfig() {
  requireFeature('teamWorkspace')
  requirePermission('editTemplates')
  const s = getSettings()
  await api('/api/workspace/config', {
    method: 'PUT',
    body: JSON.stringify({ projects: db.projects.list(), templates: s.templates, prompts: s.ai.prompts as Record<string, PromptTemplate>, masking: s.masking }),
  })
  record('team.config.push', s.team.workspaceId)
}

export async function members() {
  return api<{ id: string; name: string; email: string; role: Role }[]>('/api/workspace/members')
}

export async function invite(email: string, role: Role) {
  requirePermission('manageKeys')
  return api<{ inviteUrl: string }>('/api/workspace/invites', { method: 'POST', body: JSON.stringify({ email, role }) })
}

export async function setMemberRole(userId: string, role: Role) {
  await api(`/api/workspace/members/${userId}`, { method: 'PATCH', body: JSON.stringify({ role }) })
}

// ---------- Sharing and debrief ----------

/** Upload a redacted session so teammates (and guests with the link) can view it and comment on steps. */
export async function shareSession(sessionId: ID, opts: { public: boolean }): Promise<string> {
  requireFeature('sharing')
  const session = db.sessions.get(sessionId)
  if (!session) throw new Error('Session not found.')
  const steps = db.steps.bySession(sessionId)
  const s = getSettings()
  const secrets = steps.filter((x) => x.secret && x.value).map((x) => x.value!)
  const red = <T>(v: T) => redactDeep(v, { rules: s.masking, secrets })
  const images: Record<string, string> = {}
  for (const st of steps) {
    if (!st.screenshotId) continue
    const m = readMedia(st.screenshotId)
    if (m) images[st.screenshotId] = m.data.toString('base64')
  }
  const payload = {
    public: opts.public,
    session: red(session),
    steps: red(steps.map((x) => ({ ...x, value: x.secret ? undefined : x.value }))),
    events: red(db.events.bySession(sessionId).filter((e) => e.isFailure || e.level !== 'info')),
    defects: red(db.defects.bySession(sessionId)),
    cases: red(buildTestCases(session, steps)),
    images,
  }
  const r = await api<{ id: string; url: string }>('/api/shares', { method: 'POST', body: JSON.stringify(payload) })
  db.sessions.save({ ...session, sharedUrl: r.url })
  record('session.share', r.url, opts.public ? 'public link' : 'workspace')
  return r.url
}

/** Pull debrief comments left on shared steps into the local session. */
export async function syncComments(sessionId: ID): Promise<Step[]> {
  const session = db.sessions.get(sessionId)
  const shareId = session?.sharedUrl?.split('/s/')[1]
  if (!shareId) return db.steps.bySession(sessionId)
  const comments = await api<(StepComment & { stepId: string })[]>(`/api/shares/${shareId}/comments`)
  for (const st of db.steps.bySession(sessionId)) {
    const mine = comments.filter((c) => c.stepId === st.id).map(({ stepId: _s, ...c }) => c)
    if (mine.length) db.steps.save({ ...st, comments: mine })
  }
  return db.steps.bySession(sessionId)
}

export async function addComment(sessionId: ID, stepId: ID, text: string): Promise<StepComment> {
  const session = db.sessions.get(sessionId)
  const user = getSettings().team.user
  const comment: StepComment = { id: randomUUID(), author: user?.name ?? (getSettings().profile.name || 'Me'), text, timestamp: Date.now() }
  const shareId = session?.sharedUrl?.split('/s/')[1]
  if (shareId && signedIn()) await api(`/api/shares/${shareId}/comments`, { method: 'POST', body: JSON.stringify({ stepId, text }) })
  const step = db.steps.get(stepId)
  if (step) db.steps.save({ ...step, comments: [...(step.comments ?? []), comment] })
  return comment
}

// ---------- Guest reporting portal ----------

export interface GuestReport {
  id: string
  title: string
  description: string
  url?: string
  email?: string
  browser?: string
  screenshot?: string
  createdAt: number
  status: 'new' | 'triaged' | 'dismissed'
}

export async function guestReports(): Promise<GuestReport[]> {
  requireFeature('sharing')
  return api<GuestReport[]>('/api/guest-reports')
}

/** Turn a guest report into a session with a draft defect, ready to file. */
export async function triageGuestReport(id: string): Promise<ID> {
  const r = (await guestReports()).find((g) => g.id === id)
  if (!r) throw new Error('Report not found.')
  const now = Date.now()
  const session: Session = {
    id: randomUUID(),
    projectId: null,
    title: `Guest report: ${r.title}`,
    type: 'free',
    mode: 'browser',
    startUrl: r.url ?? '',
    status: 'ended',
    startedAt: r.createdAt,
    endedAt: now,
    tester: r.email,
    browser: r.browser ? { channel: 'chrome', version: '', userAgent: r.browser, os: '' } : undefined,
    stepCount: 1,
    failureCount: 1,
  }
  db.sessions.save(session)
  const shot = r.screenshot ? storeMedia(session.id, 'screenshot', 'image/jpeg', Buffer.from(r.screenshot.split(',').pop()!, 'base64')) : null
  const step: Step = { id: randomUUID(), sessionId: session.id, index: 0, action: 'fail', description: r.title, locators: [], value: r.description, url: r.url ?? '', status: 'failed', flags: ['Reported by a guest'], timestamp: r.createdAt, screenshotId: shot?.id }
  db.steps.save(step)
  db.defects.save({
    id: randomUUID(),
    sessionId: session.id,
    stepId: step.id,
    title: r.title,
    summary: r.description,
    stepsToReproduce: r.url ? [`Open ${r.url}`] : [],
    expected: '',
    actual: r.description,
    severity: 'major',
    environment: [r.url && `URL: ${r.url}`, r.browser && `Browser: ${r.browser}`].filter(Boolean).join(' · '),
    attachmentIds: shot ? [shot.id] : [],
    status: 'draft',
    createdAt: now,
  })
  await api(`/api/guest-reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'triaged' }) })
  return session.id
}

export function startTeam() {
  setAuditForwarder((entry) => {
    if (!signedIn()) return
    void api('/api/audit', { method: 'POST', body: JSON.stringify(entry) }).catch(() => undefined)
  })
  if (signedIn()) void pullConfig().catch(() => undefined)
}
