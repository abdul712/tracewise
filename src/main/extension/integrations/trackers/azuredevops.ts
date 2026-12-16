import { defectToHtml } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { basic, connection, http, IntegrationError, searchTerms, similarity, trimSlash } from '@main/integrations/base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from '@main/integrations/trackers/types'

const SEVERITY: Record<DefectDraft['severity'], string> = { blocker: '1 - Critical', critical: '1 - Critical', major: '2 - High', minor: '3 - Medium', trivial: '4 - Low' }
const API = 'api-version=7.1'

export function azureApi() {
  const { values, secret } = connection('azuredevops')
  if (!values.baseUrl) throw new IntegrationError('Set your Azure DevOps organization URL in Settings → Integrations.')
  const org = trimSlash(values.baseUrl)
  const auth = basic('', secret)
  return {
    org,
    defaultProject: values.project,
    auth,
    call<T>(path: string, init: RequestInit = {}): Promise<T> {
      return http<T>('Azure DevOps', `${org}${path}`, { ...init, headers: { authorization: auth, 'content-type': 'application/json', ...(init.headers ?? {}) } })
    },
  }
}

/** Keys are "Project#123". */
function parseKey(key: string, fallback?: string): { project: string; id: string } {
  const m = /^(.+)#(\d+)$/.exec(key)
  if (m) return { project: m[1], id: m[2] }
  if (!fallback) throw new IntegrationError(`Unrecognised work item ${key}`)
  return { project: fallback, id: key }
}

export class AzureDevOpsConnector implements TrackerConnector {
  private api = azureApi()

  async test() {
    try {
      const r = await this.api.call<{ count: number }>(`/_apis/projects?$top=1&${API}`)
      return { ok: true, message: `Connected · ${r.count ? 'projects visible' : 'no projects visible'}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const r = await this.api.call<{ value: { name: string }[] }>(`/_apis/projects?$top=200&${API}`)
    return { projects: r.value.map((p) => ({ key: p.name, name: p.name })), issueTypes: [{ id: 'Bug', name: 'Bug' }, { id: 'Issue', name: 'Issue' }, { id: 'Task', name: 'Task' }] }
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const project = fields.target || fields.projectKey || this.api.defaultProject
    if (!project) throw new IntegrationError('Choose an Azure DevOps project.')
    const warnings: string[] = []
    const relations: unknown[] = []
    for (const a of attachments) {
      try {
        const up = await http<{ url: string }>('Azure DevOps', `${this.api.org}/${encodeURIComponent(project)}/_apis/wit/attachments?fileName=${encodeURIComponent(a.filename)}&${API}`, {
          method: 'POST',
          headers: { authorization: this.api.auth, 'content-type': 'application/octet-stream' },
          body: new Uint8Array(a.data),
        })
        relations.push({ op: 'add', path: '/relations/-', value: { rel: 'AttachedFile', url: up.url } })
      } catch (err) {
        warnings.push(`Could not attach ${a.filename}: ${(err as Error).message}`)
      }
    }
    const type = fields.issueType || 'Bug'
    const patch = [
      { op: 'add', path: '/fields/System.Title', value: defect.title },
      { op: 'add', path: type === 'Bug' ? '/fields/Microsoft.VSTS.TCM.ReproSteps' : '/fields/System.Description', value: defectToHtml(defect) },
      { op: 'add', path: '/fields/System.Tags', value: ['tracewise', ...(fields.labels ?? [])].join('; ') },
      ...(type === 'Bug' ? [{ op: 'add', path: '/fields/Microsoft.VSTS.Common.Severity', value: SEVERITY[defect.severity] }] : []),
      ...(fields.assignee ? [{ op: 'add', path: '/fields/System.AssignedTo', value: fields.assignee }] : []),
      ...Object.entries(fields.customFields ?? {}).map(([k, v]) => ({ op: 'add', path: `/fields/${k}`, value: v })),
      ...relations,
    ]
    const item = await http<{ id: number; _links: { html: { href: string } } }>('Azure DevOps', `${this.api.org}/${encodeURIComponent(project)}/_apis/wit/workitems/$${encodeURIComponent(type)}?${API}`, {
      method: 'POST',
      headers: { authorization: this.api.auth, 'content-type': 'application/json-patch+json' },
      body: JSON.stringify(patch),
    })
    return { key: `${project}#${item.id}`, url: item._links.html.href, attachmentsUploaded: relations.length, warnings }
  }

  async search(text: string, fields: FileFields) {
    const project = fields.target || fields.projectKey || this.api.defaultProject
    if (!project) return []
    const terms = searchTerms(text, 4)
    if (!terms.length) return []
    const where = terms.map((t) => `[System.Title] CONTAINS '${t.replace(/'/g, "''")}'`).join(' OR ')
    const r = await this.api.call<{ workItems: { id: number }[] }>(`/${encodeURIComponent(project)}/_apis/wit/wiql?$top=25&${API}`, {
      method: 'POST',
      body: JSON.stringify({ query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] NOT IN ('Closed','Done','Resolved','Removed') AND (${where}) ORDER BY [System.ChangedDate] DESC` }),
    })
    if (!r.workItems.length) return []
    const items = await this.api.call<{ value: { id: number; fields: Record<string, string>; _links?: { html?: { href: string } } }[] }>(
      `/_apis/wit/workitems?ids=${r.workItems.map((w) => w.id).join(',')}&fields=System.Title,System.State&${API}`,
    )
    return items.value.map((i) => ({
      key: `${project}#${i.id}`,
      title: i.fields['System.Title'],
      url: `${this.api.org}/${encodeURIComponent(project)}/_workitems/edit/${i.id}`,
      status: i.fields['System.State'],
      score: similarity(text, i.fields['System.Title']),
    }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    if (!keys.length) return []
    const ids = keys.map((k) => parseKey(k, this.api.defaultProject).id)
    const items = await this.api.call<{ value: { id: number; fields: Record<string, string> }[] }>(`/_apis/wit/workitems?ids=${ids.join(',')}&fields=System.State&${API}`)
    return items.value.map((i) => {
      const key = keys.find((k) => k.endsWith(`#${i.id}`)) ?? String(i.id)
      const state = i.fields['System.State']
      return { key, status: state, resolved: ['Resolved', 'Closed', 'Done'].includes(state) }
    })
  }

  async comment(key: string, text: string) {
    const { project, id } = parseKey(key, this.api.defaultProject)
    await this.api.call(`/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments?api-version=7.1-preview.4`, { method: 'POST', body: JSON.stringify({ text: text.replace(/\n/g, '<br/>') }) })
  }

  async transitions() {
    return ['Active', 'Resolved', 'Closed'].map((s) => ({ id: s, name: s }))
  }

  async transition(key: string, state: string) {
    const { id } = parseKey(key, this.api.defaultProject)
    await http('Azure DevOps', `${this.api.org}/_apis/wit/workitems/${id}?${API}`, {
      method: 'PATCH',
      headers: { authorization: this.api.auth, 'content-type': 'application/json-patch+json' },
      body: JSON.stringify([{ op: 'add', path: '/fields/System.State', value: state }]),
    })
  }
}
