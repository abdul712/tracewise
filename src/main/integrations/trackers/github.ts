import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, http, IntegrationError, searchTerms, similarity, trimSlash } from '../base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from './types'

export function githubApi() {
  const { values, secret } = connection('github')
  const base = trimSlash(values.baseUrl || 'https://api.github.com')
  return {
    base,
    call<T>(path: string, init: RequestInit = {}): Promise<T> {
      return http<T>('GitHub', `${base}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${secret}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', ...(init.headers ?? {}) },
      })
    },
  }
}

/** "owner/repo#12" → parts. */
function parseKey(key: string, repo?: string): { repo: string; number: string } {
  const m = /^(.+?)#(\d+)$/.exec(key)
  if (m) return { repo: m[1], number: m[2] }
  if (!repo) throw new IntegrationError(`Cannot tell which repository ${key} belongs to.`)
  return { repo, number: key.replace('#', '') }
}

export class GitHubConnector implements TrackerConnector {
  private api = githubApi()

  async test() {
    try {
      const me = await this.api.call<{ login: string }>('/user')
      return { ok: true, message: `Connected as ${me.login}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const repos = await this.api.call<{ full_name: string; has_issues: boolean }[]>('/user/repos?per_page=100&sort=pushed')
    return { projects: repos.filter((r) => r.has_issues).map((r) => ({ key: r.full_name, name: r.full_name })), issueTypes: [] }
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const repo = fields.target || fields.projectKey
    if (!repo || !repo.includes('/')) throw new IntegrationError('Choose a GitHub repository (owner/name).')
    const issue = await this.api.call<{ number: number; html_url: string }>(`/repos/${repo}/issues`, {
      method: 'POST',
      body: JSON.stringify({ title: defect.title, body: defectToMarkdown(defect), labels: ['bug', ...(fields.labels ?? [])], assignees: fields.assignee ? [fields.assignee] : undefined }),
    })
    const warnings = attachments.length
      ? [`GitHub's API cannot upload images. ${attachments.length} attachment(s) were not uploaded; export them from the session and drag them into the issue.`]
      : []
    return { key: `${repo}#${issue.number}`, url: issue.html_url, attachmentsUploaded: 0, warnings }
  }

  async search(text: string, fields: FileFields) {
    const repo = fields.target || fields.projectKey
    const terms = searchTerms(text).join(' ')
    if (!terms) return []
    const q = encodeURIComponent(`${terms} ${repo ? `repo:${repo}` : ''} is:issue is:open in:title`)
    const r = await this.api.call<{ items: { number: number; title: string; html_url: string; state: string; repository_url: string }[] }>(`/search/issues?q=${q}&per_page=20`)
    return r.items.map((i) => ({ key: `${i.repository_url.split('/repos/')[1]}#${i.number}`, title: i.title, url: i.html_url, status: i.state, score: similarity(text, i.title) }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const { repo, number } = parseKey(key)
      const i = await this.api.call<{ state: string; state_reason?: string }>(`/repos/${repo}/issues/${number}`).catch(() => null)
      if (i) out.push({ key, status: i.state_reason ? `${i.state} (${i.state_reason})` : i.state, resolved: i.state === 'closed' && i.state_reason !== 'not_planned' })
    }
    return out
  }

  async comment(key: string, body: string) {
    const { repo, number } = parseKey(key)
    await this.api.call(`/repos/${repo}/issues/${number}/comments`, { method: 'POST', body: JSON.stringify({ body }) })
  }

  async transitions() {
    return [
      { id: 'closed', name: 'Close' },
      { id: 'open', name: 'Reopen' },
    ]
  }

  async transition(key: string, id: string) {
    const { repo, number } = parseKey(key)
    await this.api.call(`/repos/${repo}/issues/${number}`, { method: 'PATCH', body: JSON.stringify({ state: id }) })
  }
}
