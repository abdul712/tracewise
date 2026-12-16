import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, http, IntegrationError, readError, searchTerms, similarity, trimSlash } from '@main/integrations/base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from '@main/integrations/trackers/types'

export class YouTrackConnector implements TrackerConnector {
  private base: string
  private token: string

  constructor() {
    const { values, secret } = connection('youtrack')
    if (!values.baseUrl) throw new IntegrationError('Set your YouTrack URL in Settings → Integrations.')
    this.base = trimSlash(values.baseUrl)
    this.token = secret
  }

  private call<T>(path: string, init: RequestInit = {}): Promise<T> {
    return http<T>('YouTrack', `${this.base}/api${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, accept: 'application/json', ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
    })
  }

  async test() {
    try {
      const me = await this.call<{ login: string }>('/users/me?fields=login')
      return { ok: true, message: `Connected as ${me.login}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const ps = await this.call<{ id: string; name: string; shortName: string }[]>('/admin/projects?fields=id,name,shortName&$top=200')
    return { projects: ps.map((p) => ({ key: p.id, name: `${p.name} (${p.shortName})` })), issueTypes: [] }
  }

  private async attach(id: string, attachments: Attachment[], warnings: string[]) {
    let n = 0
    for (const a of attachments) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(a.data)], { type: a.mime }), a.filename)
      const res = await fetch(`${this.base}/api/issues/${id}/attachments?fields=id`, { method: 'POST', headers: { authorization: `Bearer ${this.token}` }, body: form })
      if (res.ok) n++
      else warnings.push(`Could not attach ${a.filename}: ${await readError(res, 'YouTrack')}`)
    }
    return n
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const project = fields.target || fields.projectKey
    if (!project) throw new IntegrationError('Choose a YouTrack project.')
    const issue = await this.call<{ id: string; idReadable: string }>('/issues?fields=id,idReadable', {
      method: 'POST',
      body: JSON.stringify({ project: { id: project }, summary: defect.title, description: defectToMarkdown(defect) }),
    })
    const warnings: string[] = []
    const n = await this.attach(issue.id, attachments, warnings)
    return { key: issue.idReadable, url: `${this.base}/issue/${issue.idReadable}`, attachmentsUploaded: n, warnings }
  }

  async search(text: string, fields: FileFields) {
    const project = fields.target || fields.projectKey
    const q = `${project ? `project: {${project}} ` : ''}#Unresolved ${searchTerms(text, 4).join(' ')}`
    const issues = await this.call<{ idReadable: string; summary: string }[]>(`/issues?fields=idReadable,summary&$top=20&query=${encodeURIComponent(q)}`)
    return issues.map((i) => ({ key: i.idReadable, title: i.summary, url: `${this.base}/issue/${i.idReadable}`, status: 'Open', score: similarity(text, i.summary) }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const i = await this.call<{ resolved: number | null; customFields: { name: string; value?: { name?: string } }[] }>(`/issues/${key}?fields=resolved,customFields(name,value(name))`).catch(() => null)
      if (!i) continue
      const state = i.customFields.find((f) => f.name === 'State')?.value?.name ?? (i.resolved ? 'Resolved' : 'Open')
      out.push({ key, status: state, resolved: Boolean(i.resolved) })
    }
    return out
  }

  async comment(key: string, text: string, attachments: Attachment[] = []) {
    const warnings: string[] = []
    if (attachments.length) await this.attach(key, attachments, warnings)
    await this.call(`/issues/${key}/comments?fields=id`, { method: 'POST', body: JSON.stringify({ text }) })
  }

  async transitions() {
    return ['Open', 'In Progress', 'Fixed', 'Verified'].map((s) => ({ id: s, name: s }))
  }

  async transition(key: string, state: string) {
    await this.call(`/issues/${key}/execute`, { method: 'POST', body: JSON.stringify({ query: `State ${state}`, issues: [{ idReadable: key }] }) }).catch(() =>
      this.call('/commands', { method: 'POST', body: JSON.stringify({ query: `State ${state}`, issues: [{ idReadable: key }] }) }),
    )
  }
}
