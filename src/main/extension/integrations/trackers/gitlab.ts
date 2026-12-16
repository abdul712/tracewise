import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, http, IntegrationError, readError, searchTerms, similarity, trimSlash } from '@main/integrations/base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from '@main/integrations/trackers/types'

export function gitlabApi() {
  const { values, secret } = connection('gitlab')
  const base = trimSlash(values.baseUrl || 'https://gitlab.com')
  return {
    base,
    secret,
    call<T>(path: string, init: RequestInit = {}): Promise<T> {
      return http<T>('GitLab', `${base}/api/v4${path}`, {
        ...init,
        headers: { 'PRIVATE-TOKEN': secret, ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
      })
    },
  }
}

const pid = (p: string) => encodeURIComponent(p)

function parseKey(key: string): { project: string; iid: string } {
  const m = /^(.+?)#(\d+)$/.exec(key)
  if (!m) throw new IntegrationError(`Unrecognised GitLab issue ${key}`)
  return { project: m[1], iid: m[2] }
}

export class GitLabConnector implements TrackerConnector {
  private api = gitlabApi()

  async test() {
    try {
      const me = await this.api.call<{ username: string }>('/user')
      return { ok: true, message: `Connected as ${me.username}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const projects = await this.api.call<{ path_with_namespace: string; name_with_namespace: string }[]>('/projects?membership=true&per_page=100&order_by=last_activity_at')
    return { projects: projects.map((p) => ({ key: p.path_with_namespace, name: p.name_with_namespace })), issueTypes: [] }
  }

  private async upload(project: string, a: Attachment): Promise<string> {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(a.data)], { type: a.mime }), a.filename)
    const res = await fetch(`${this.api.base}/api/v4/projects/${pid(project)}/uploads`, { method: 'POST', headers: { 'PRIVATE-TOKEN': this.api.secret }, body: form })
    if (!res.ok) throw new IntegrationError(await readError(res, 'GitLab'))
    return ((await res.json()) as { markdown: string }).markdown
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const project = fields.target || fields.projectKey
    if (!project) throw new IntegrationError('Choose a GitLab project.')
    const warnings: string[] = []
    const embeds: string[] = []
    for (const a of attachments) {
      try {
        embeds.push(await this.upload(project, a))
      } catch (err) {
        warnings.push(`Could not attach ${a.filename}: ${(err as Error).message}`)
      }
    }
    const description = defectToMarkdown(defect) + (embeds.length ? `\n\n## Evidence\n${embeds.join('\n')}` : '')
    const issue = await this.api.call<{ iid: number; web_url: string }>(`/projects/${pid(project)}/issues`, {
      method: 'POST',
      body: JSON.stringify({ title: defect.title, description, labels: ['bug', `severity::${defect.severity}`, ...(fields.labels ?? [])].join(','), issue_type: 'issue' }),
    })
    return { key: `${project}#${issue.iid}`, url: issue.web_url, attachmentsUploaded: embeds.length, warnings }
  }

  async search(text: string, fields: FileFields) {
    const project = fields.target || fields.projectKey
    if (!project) return []
    const issues = await this.api.call<{ iid: number; title: string; web_url: string; state: string }[]>(
      `/projects/${pid(project)}/issues?state=opened&in=title&search=${encodeURIComponent(searchTerms(text, 4).join(' '))}&per_page=20`,
    )
    return issues.map((i) => ({ key: `${project}#${i.iid}`, title: i.title, url: i.web_url, status: i.state, score: similarity(text, i.title) }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const { project, iid } = parseKey(key)
      const i = await this.api.call<{ state: string }>(`/projects/${pid(project)}/issues/${iid}`).catch(() => null)
      if (i) out.push({ key, status: i.state, resolved: i.state === 'closed' })
    }
    return out
  }

  async comment(key: string, body: string) {
    const { project, iid } = parseKey(key)
    await this.api.call(`/projects/${pid(project)}/issues/${iid}/notes`, { method: 'POST', body: JSON.stringify({ body }) })
  }

  async transitions() {
    return [
      { id: 'close', name: 'Close' },
      { id: 'reopen', name: 'Reopen' },
    ]
  }

  async transition(key: string, id: string) {
    const { project, iid } = parseKey(key)
    await this.api.call(`/projects/${pid(project)}/issues/${iid}`, { method: 'PUT', body: JSON.stringify({ state_event: id }) })
  }
}
