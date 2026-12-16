import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, http, IntegrationError, readError, similarity } from '@main/integrations/base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from '@main/integrations/trackers/types'

const PRIORITY: Record<DefectDraft['severity'], number> = { blocker: 1, critical: 1, major: 2, minor: 3, trivial: 4 }
const BASE = 'https://api.clickup.com/api/v2'

export class ClickUpConnector implements TrackerConnector {
  private token = connection('clickup').secret

  private call<T>(path: string, init: RequestInit = {}): Promise<T> {
    return http<T>('ClickUp', `${BASE}${path}`, { ...init, headers: { authorization: this.token, 'content-type': 'application/json', ...(init.headers ?? {}) } })
  }

  async test() {
    try {
      const me = await this.call<{ user: { username: string } }>('/user')
      return { ok: true, message: `Connected as ${me.user.username}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  /** ClickUp files tasks into lists; list every list the token can see. */
  async meta() {
    const lists: { key: string; name: string }[] = []
    const { teams } = await this.call<{ teams: { id: string; name: string }[] }>('/team')
    for (const team of teams) {
      const { spaces } = await this.call<{ spaces: { id: string; name: string }[] }>(`/team/${team.id}/space?archived=false`)
      for (const space of spaces) {
        const direct = await this.call<{ lists: { id: string; name: string }[] }>(`/space/${space.id}/list?archived=false`)
        for (const l of direct.lists) lists.push({ key: l.id, name: `${space.name} / ${l.name}` })
        const { folders } = await this.call<{ folders: { name: string; lists: { id: string; name: string }[] }[] }>(`/space/${space.id}/folder?archived=false`)
        for (const f of folders) for (const l of f.lists) lists.push({ key: l.id, name: `${space.name} / ${f.name} / ${l.name}` })
      }
    }
    return { projects: lists, issueTypes: [] }
  }

  private async attach(taskId: string, attachments: Attachment[], warnings: string[]) {
    let n = 0
    for (const a of attachments) {
      const form = new FormData()
      form.append('attachment', new Blob([new Uint8Array(a.data)], { type: a.mime }), a.filename)
      const res = await fetch(`${BASE}/task/${taskId}/attachment`, { method: 'POST', headers: { authorization: this.token }, body: form })
      if (res.ok) n++
      else warnings.push(`Could not attach ${a.filename}: ${await readError(res, 'ClickUp')}`)
    }
    return n
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const list = fields.target || fields.projectKey
    if (!list) throw new IntegrationError('Choose a ClickUp list.')
    const task = await this.call<{ id: string; url: string; custom_id?: string }>(`/list/${list}/task`, {
      method: 'POST',
      body: JSON.stringify({ name: defect.title, markdown_description: defectToMarkdown(defect), priority: PRIORITY[defect.severity], tags: ['tracewise', ...(fields.labels ?? [])] }),
    })
    const warnings: string[] = []
    const n = await this.attach(task.id, attachments, warnings)
    return { key: task.custom_id ?? task.id, url: task.url, attachmentsUploaded: n, warnings }
  }

  async search(text: string, fields: FileFields) {
    const list = fields.target || fields.projectKey
    if (!list) return []
    const { tasks } = await this.call<{ tasks: { id: string; name: string; url: string; status: { status: string } }[] }>(`/list/${list}/task?include_closed=false&page=0`)
    return tasks
      .map((t) => ({ key: t.id, title: t.name, url: t.url, status: t.status.status, score: similarity(text, t.name) }))
      .filter((t) => t.score > 0.1)
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const t = await this.call<{ status: { status: string; type: string } }>(`/task/${key}`).catch(() => null)
      if (t) out.push({ key, status: t.status.status, resolved: ['closed', 'done'].includes(t.status.type) })
    }
    return out
  }

  async comment(key: string, text: string, attachments: Attachment[] = []) {
    const warnings: string[] = []
    if (attachments.length) await this.attach(key, attachments, warnings)
    await this.call(`/task/${key}/comment`, { method: 'POST', body: JSON.stringify({ comment_text: text }) })
  }

  async transitions(key: string) {
    const t = await this.call<{ list: { id: string } }>(`/task/${key}`)
    const l = await this.call<{ statuses: { status: string }[] }>(`/list/${t.list.id}`)
    return l.statuses.map((s) => ({ id: s.status, name: s.status }))
  }

  async transition(key: string, status: string) {
    await this.call(`/task/${key}`, { method: 'PUT', body: JSON.stringify({ status }) })
  }
}
