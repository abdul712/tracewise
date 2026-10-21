import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, IntegrationError, searchTerms, similarity } from '../base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from './types'

const PRIORITY: Record<DefectDraft['severity'], number> = { blocker: 1, critical: 1, major: 2, minor: 3, trivial: 4 }

export class LinearConnector implements TrackerConnector {
  private token = connection('linear').secret

  private async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { authorization: this.token, 'content-type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    })
    const json = (await res.json()) as { data?: T; errors?: { message: string }[] }
    if (!res.ok || json.errors?.length) throw new IntegrationError(`Linear: ${json.errors?.map((e) => e.message).join('; ') ?? `HTTP ${res.status}`}`)
    return json.data as T
  }

  async test() {
    try {
      const d = await this.gql<{ viewer: { name: string } }>('query { viewer { name } }')
      return { ok: true, message: `Connected as ${d.viewer.name}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const d = await this.gql<{ teams: { nodes: { id: string; name: string; key: string }[] } }>('query { teams(first: 100) { nodes { id name key } } }')
    return { projects: d.teams.nodes.map((t) => ({ key: t.id, name: `${t.name} (${t.key})` })), issueTypes: [] }
  }

  /** Upload a file to Linear's storage and return its asset URL for embedding. */
  private async upload(a: Attachment): Promise<string> {
    const d = await this.gql<{ fileUpload: { uploadFile: { uploadUrl: string; assetUrl: string; headers: { key: string; value: string }[] } } }>(
      `mutation($contentType: String!, $filename: String!, $size: Int!) {
        fileUpload(contentType: $contentType, filename: $filename, size: $size) { uploadFile { uploadUrl assetUrl headers { key value } } }
      }`,
      { contentType: a.mime, filename: a.filename, size: a.data.length },
    )
    const f = d.fileUpload.uploadFile
    const headers: Record<string, string> = { 'content-type': a.mime, 'cache-control': 'public, max-age=31536000' }
    for (const h of f.headers) headers[h.key] = h.value
    const res = await fetch(f.uploadUrl, { method: 'PUT', headers, body: new Uint8Array(a.data) })
    if (!res.ok) throw new IntegrationError(`Upload failed (${res.status})`)
    return f.assetUrl
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const teamId = fields.target || fields.projectKey
    if (!teamId) throw new IntegrationError('Choose a Linear team.')
    const warnings: string[] = []
    const embeds: string[] = []
    for (const a of attachments) {
      try {
        const url = await this.upload(a)
        embeds.push(a.mime.startsWith('image/') ? `![${a.filename}](${url})` : `[${a.filename}](${url})`)
      } catch (err) {
        warnings.push(`Could not attach ${a.filename}: ${(err as Error).message}`)
      }
    }
    const description = defectToMarkdown(defect) + (embeds.length ? `\n\n## Evidence\n${embeds.join('\n')}` : '')
    const d = await this.gql<{ issueCreate: { success: boolean; issue: { identifier: string; url: string } } }>(
      `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }`,
      { input: { teamId, title: defect.title, description, priority: PRIORITY[defect.severity] } },
    )
    return { key: d.issueCreate.issue.identifier, url: d.issueCreate.issue.url, attachmentsUploaded: embeds.length, warnings }
  }

  async search(text: string, fields: FileFields) {
    const term = searchTerms(text, 5).join(' ')
    if (!term) return []
    const d = await this.gql<{ searchIssues: { nodes: { identifier: string; title: string; url: string; state: { name: string; type: string }; team: { id: string } }[] } }>(
      `query($term: String!) { searchIssues(term: $term, first: 25) { nodes { identifier title url state { name type } team { id } } } }`,
      { term },
    )
    const team = fields.target || fields.projectKey
    return d.searchIssues.nodes
      .filter((i) => !['completed', 'canceled'].includes(i.state.type) && (!team || i.team.id === team))
      .map((i) => ({ key: i.identifier, title: i.title, url: i.url, status: i.state.name, score: similarity(text, i.title) }))
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const d = await this.gql<{ issue: { state: { name: string; type: string } } }>(`query($id: String!) { issue(id: $id) { state { name type } } }`, { id: key }).catch(() => null)
      if (d) out.push({ key, status: d.issue.state.name, resolved: d.issue.state.type === 'completed' })
    }
    return out
  }

  async comment(key: string, body: string) {
    const d = await this.gql<{ issue: { id: string } }>(`query($id: String!) { issue(id: $id) { id } }`, { id: key })
    await this.gql(`mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`, { input: { issueId: d.issue.id, body } })
  }

  async transitions(key: string) {
    const d = await this.gql<{ issue: { team: { states: { nodes: { id: string; name: string }[] } } } }>(`query($id: String!) { issue(id: $id) { team { states { nodes { id name } } } } }`, { id: key })
    return d.issue.team.states.nodes
  }

  async transition(key: string, id: string) {
    await this.gql(`mutation($id: String!, $state: String!) { issueUpdate(id: $id, input: { stateId: $state }) { success } }`, { id: key, state: id })
  }
}
