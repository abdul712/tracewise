import type { DefectDraft } from '@shared/types'
import { basic, connection, http, IntegrationError, readError, searchTerms, similarity, trimSlash } from '../base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from './types'

type AdfNode = Record<string, unknown>

const text = (t: string): AdfNode => ({ type: 'text', text: t })
const para = (t: string): AdfNode => ({ type: 'paragraph', content: t ? [text(t)] : [] })
const heading = (t: string): AdfNode => ({ type: 'heading', attrs: { level: 3 }, content: [text(t)] })
const link = (label: string, href: string): AdfNode => ({ type: 'paragraph', content: [{ type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] }] })

/** Atlassian Document Format body for Jira Cloud (REST v3). */
export function defectToAdf(d: DefectDraft): AdfNode {
  const multiline = (t: string) => t.split('\n').filter(Boolean).map(para)
  return {
    type: 'doc',
    version: 1,
    content: [
      ...multiline(d.summary),
      ...(d.stepsToReproduce.length
        ? [heading('Steps to reproduce'), { type: 'orderedList', content: d.stepsToReproduce.filter(Boolean).map((s) => ({ type: 'listItem', content: [para(s)] })) }]
        : []),
      ...(d.expected ? [heading('Expected result'), ...multiline(d.expected)] : []),
      ...(d.actual ? [heading('Actual result'), ...multiline(d.actual)] : []),
      ...(d.environment ? [heading('Environment'), para(d.environment)] : []),
      para(`Severity: ${d.severity}`),
      ...(d.rootCauseHint ? [heading('Possible cause'), para(d.rootCauseHint)] : []),
      ...(d.observability?.length ? [heading('Backend traces'), ...d.observability.map((o) => link(o.name, o.url))] : []),
      { type: 'paragraph', content: [{ type: 'text', text: 'Filed with Tracewise', marks: [{ type: 'em' }] }] },
    ],
  }
}

/** Jira wiki markup body for Jira Data Center (REST v2). */
export function defectToWiki(d: DefectDraft): string {
  return [
    d.summary,
    '',
    ...(d.stepsToReproduce.length ? ['h3. Steps to reproduce', ...d.stepsToReproduce.filter(Boolean).map((s) => `# ${s}`), ''] : []),
    ...(d.expected ? ['h3. Expected result', d.expected, ''] : []),
    ...(d.actual ? ['h3. Actual result', d.actual, ''] : []),
    ...(d.environment ? ['h3. Environment', d.environment] : []),
    `Severity: ${d.severity}`,
    d.rootCauseHint ? `\nh3. Possible cause\n${d.rootCauseHint}` : '',
    d.observability?.length ? `\nh3. Backend traces\n${d.observability.map((o) => `* [${o.name}|${o.url}]`).join('\n')}` : '',
    '',
    '_Filed with Tracewise_',
  ].join('\n')
}

export class JiraConnector implements TrackerConnector {
  private base: string
  private v: '2' | '3'
  private dc: boolean
  private auth: string

  constructor() {
    const { values, secret } = connection('jira')
    if (!values.baseUrl) throw new IntegrationError('Set your Jira site URL in Settings → Integrations.')
    this.base = trimSlash(values.baseUrl)
    this.dc = values.deployment === 'datacenter'
    this.v = this.dc ? '2' : '3'
    // Cloud: email + API token (Basic). Data Center: personal access token (Bearer).
    this.auth = this.dc ? `Bearer ${secret}` : basic(values.email ?? '', secret)
  }

  private api<T>(path: string, init: RequestInit = {}): Promise<T> {
    return http<T>('Jira', `${this.base}/rest/api/${this.v}${path}`, {
      ...init,
      headers: { authorization: this.auth, accept: 'application/json', ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
    })
  }

  async test() {
    try {
      const me = await this.api<{ displayName?: string; name?: string }>('/myself')
      return { ok: true, message: `Connected as ${me.displayName ?? me.name}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta(projectKey?: string) {
    const projects = this.dc
      ? await this.api<{ key: string; name: string }[]>('/project')
      : (await this.api<{ values: { key: string; name: string }[] }>('/project/search?maxResults=100&orderBy=name')).values
    let issueTypes: { id: string; name: string }[] = []
    if (projectKey) {
      const res = await this.api<{ issueTypes?: { id: string; name: string }[]; values?: { id: string; name: string }[] }>(`/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`)
      issueTypes = (res.issueTypes ?? res.values ?? []).map((t) => ({ id: t.id, name: t.name }))
    }
    return { projects: projects.map((p) => ({ key: p.key, name: p.name })), issueTypes }
  }

  /** Map custom field names to ids so templates can say "Found in build". */
  private async resolveFields(custom: Record<string, string>): Promise<Record<string, unknown>> {
    const entries = Object.entries(custom).filter(([, v]) => v !== '')
    if (!entries.length) return {}
    const all = await this.api<{ id: string; name: string; schema?: { type?: string } }[]>('/field').catch(() => [])
    const out: Record<string, unknown> = {}
    for (const [key, raw] of entries) {
      const f = all.find((x) => x.id === key || x.name.toLowerCase() === key.toLowerCase())
      const id = f?.id ?? key
      let value: unknown = raw
      if (raw.startsWith('{') || raw.startsWith('[')) {
        try {
          value = JSON.parse(raw)
        } catch {
          value = raw
        }
      } else if (f?.schema?.type === 'option') value = { value: raw }
      else if (f?.schema?.type === 'number') value = Number(raw)
      else if (f?.schema?.type === 'array') value = raw.split(',').map((s) => s.trim())
      out[id] = value
    }
    return out
  }

  private async accountId(assignee: string): Promise<Record<string, string> | undefined> {
    if (!assignee) return undefined
    if (this.dc) return { name: assignee }
    const users = await this.api<{ accountId: string }[]>(`/user/search?query=${encodeURIComponent(assignee)}`).catch(() => [])
    return users[0] ? { accountId: users[0].accountId } : undefined
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    if (!fields.projectKey) throw new IntegrationError('Choose a Jira project.')
    const labels = [...new Set([...(fields.labels ?? []), 'tracewise', `severity-${defect.severity}`])].map((l) => l.replace(/\s+/g, '-'))
    const base: Record<string, unknown> = {
      project: { key: fields.projectKey },
      summary: defect.title.slice(0, 250),
      issuetype: { name: fields.issueType || 'Bug' },
      description: this.dc ? defectToWiki(defect) : defectToAdf(defect),
      labels,
      ...(fields.components?.length ? { components: fields.components.map((name) => ({ name })) } : {}),
      ...(await this.resolveFields(fields.customFields ?? {})),
    }
    const assignee = await this.accountId(fields.assignee ?? '')
    if (assignee) base.assignee = assignee
    const warnings: string[] = []
    let created: { key: string }
    try {
      created = await this.api<{ key: string }>('/issue', { method: 'POST', body: JSON.stringify({ fields: fields.priority ? { ...base, priority: { name: fields.priority } } : base }) })
    } catch (err) {
      // Priority or assignee may not be on the create screen; retry with the essentials.
      if (!/priority|assignee|components/i.test((err as Error).message)) throw err
      warnings.push(`Some fields were not accepted by Jira and were skipped: ${(err as Error).message}`)
      delete base.assignee
      delete base.components
      created = await this.api<{ key: string }>('/issue', { method: 'POST', body: JSON.stringify({ fields: base }) })
    }
    const uploaded = await this.attach(created.key, attachments, warnings)
    return { key: created.key, url: `${this.base}/browse/${created.key}`, attachmentsUploaded: uploaded, warnings }
  }

  private async attach(key: string, attachments: Attachment[], warnings: string[]): Promise<number> {
    let uploaded = 0
    for (const a of attachments) {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(a.data)], { type: a.mime }), a.filename)
      const res = await fetch(`${this.base}/rest/api/${this.v}/issue/${key}/attachments`, {
        method: 'POST',
        headers: { authorization: this.auth, 'X-Atlassian-Token': 'no-check' },
        body: form,
      })
      if (res.ok) uploaded++
      else warnings.push(`Could not attach ${a.filename}: ${await readError(res, 'Jira')}`)
    }
    return uploaded
  }

  private async jql(jql: string, fields: string[], max = 20): Promise<{ key: string; fields: Record<string, unknown> }[]> {
    if (this.dc) {
      const r = await this.api<{ issues: { key: string; fields: Record<string, unknown> }[] }>(`/search?jql=${encodeURIComponent(jql)}&fields=${fields.join(',')}&maxResults=${max}`)
      return r.issues
    }
    const r = await this.api<{ issues: { key: string; fields: Record<string, unknown> }[] }>('/search/jql', { method: 'POST', body: JSON.stringify({ jql, fields, maxResults: max }) })
    return r.issues
  }

  async search(textQuery: string, fields: FileFields) {
    const terms = searchTerms(textQuery)
    if (!terms.length) return []
    const words = terms.map((t) => t.replace(/["\\]/g, '')).join(' ')
    const scope = fields.projectKey ? `project = "${fields.projectKey}" AND ` : ''
    const issues = await this.jql(`${scope}statusCategory != Done AND text ~ "${words}" ORDER BY updated DESC`, ['summary', 'status'], 25).catch(async () =>
      // Fall back to OR-ing terms when the phrase search finds nothing usable.
      this.jql(`${scope}statusCategory != Done AND (${terms.map((t) => `summary ~ "${t.replace(/["\\]/g, '')}"`).join(' OR ')}) ORDER BY updated DESC`, ['summary', 'status'], 25),
    )
    return issues.map((i) => ({
      key: i.key,
      title: String(i.fields.summary ?? ''),
      url: `${this.base}/browse/${i.key}`,
      status: (i.fields.status as { name?: string })?.name,
      score: similarity(textQuery, String(i.fields.summary ?? '')),
    }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    if (!keys.length) return []
    const issues = await this.jql(`key in (${keys.join(',')})`, ['status', 'resolution'], keys.length)
    return issues.map((i) => {
      const st = i.fields.status as { name?: string; statusCategory?: { key?: string } }
      return { key: i.key, status: st?.name ?? '', resolved: st?.statusCategory?.key === 'done' || Boolean(i.fields.resolution) }
    })
  }

  async comment(key: string, body: string, attachments: Attachment[] = []) {
    const warnings: string[] = []
    if (attachments.length) await this.attach(key, attachments, warnings)
    const payload = this.dc ? { body } : { body: { type: 'doc', version: 1, content: body.split('\n').filter(Boolean).map(para) } }
    await this.api(`/issue/${key}/comment`, { method: 'POST', body: JSON.stringify(payload) })
  }

  async transitions(key: string) {
    const r = await this.api<{ transitions: { id: string; name: string }[] }>(`/issue/${key}/transitions`)
    return r.transitions.map((t) => ({ id: t.id, name: t.name }))
  }

  async transition(key: string, id: string) {
    await this.api(`/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id } }) })
  }

  /** Stories and test cases for linking a session (JQL or key search). */
  async findIssues(query: string): Promise<{ key: string; summary: string; type: string; url: string }[]> {
    const q = query.trim()
    const jql = /^[A-Z][A-Z0-9_]+-\d+$/i.test(q)
      ? `key = "${q.toUpperCase()}"`
      : q.toLowerCase().includes(' and ') || q.includes('=')
        ? q
        : `text ~ "${q.replace(/["\\]/g, '')}" ORDER BY updated DESC`
    const issues = await this.jql(jql, ['summary', 'issuetype'], 20)
    return issues.map((i) => ({ key: i.key, summary: String(i.fields.summary ?? ''), type: (i.fields.issuetype as { name?: string })?.name ?? '', url: `${this.base}/browse/${i.key}` }))
  }

  /** Tests in an Xray test execution (Xray Cloud exposes them on the Jira issue as links). */
  async issue(key: string): Promise<{ key: string; summary: string; description: string; url: string; links: string[] }> {
    const i = await this.api<{ key: string; fields: { summary: string; description?: unknown; issuelinks?: { outwardIssue?: { key: string }; inwardIssue?: { key: string } }[] } }>(
      `/issue/${key}?fields=summary,description,issuelinks`,
    )
    const description = typeof i.fields.description === 'string' ? i.fields.description : adfToText(i.fields.description)
    const links = (i.fields.issuelinks ?? []).map((l) => l.outwardIssue?.key ?? l.inwardIssue?.key ?? '').filter(Boolean)
    return { key: i.key, summary: i.fields.summary, description, url: `${this.base}/browse/${i.key}`, links }
  }
}

export function adfToText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const n = node as { type?: string; text?: string; content?: unknown[] }
  if (n.type === 'text') return n.text ?? ''
  const inner = (n.content ?? []).map(adfToText).join(n.type === 'doc' ? '\n' : '')
  return ['paragraph', 'heading', 'listItem'].includes(n.type ?? '') ? `${inner}\n` : inner
}
