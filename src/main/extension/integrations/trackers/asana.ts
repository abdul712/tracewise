import { defectToMarkdown } from '@shared/defect'
import type { DefectDraft } from '@shared/types'
import { connection, http, IntegrationError, readError, similarity } from '@main/integrations/base'
import type { Attachment, FileFields, IssueStatus, TrackerConnector } from '@main/integrations/trackers/types'

const BASE = 'https://app.asana.com/api/1.0'

export class AsanaConnector implements TrackerConnector {
  private token = connection('asana').secret

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const r = await http<{ data: T }>('Asana', `${BASE}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, accept: 'application/json', ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
    })
    return r.data
  }

  async test() {
    try {
      const me = await this.call<{ name: string }>('/users/me')
      return { ok: true, message: `Connected as ${me.name}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async meta() {
    const workspaces = await this.call<{ gid: string; name: string }[]>('/workspaces')
    const projects: { key: string; name: string }[] = []
    for (const w of workspaces) {
      const ps = await this.call<{ gid: string; name: string }[]>(`/projects?workspace=${w.gid}&archived=false&limit=100`)
      for (const p of ps) projects.push({ key: p.gid, name: `${w.name} / ${p.name}` })
    }
    return { projects, issueTypes: [] }
  }

  private async attach(taskGid: string, attachments: Attachment[], warnings: string[]) {
    let n = 0
    for (const a of attachments) {
      const form = new FormData()
      form.append('parent', taskGid)
      form.append('file', new Blob([new Uint8Array(a.data)], { type: a.mime }), a.filename)
      const res = await fetch(`${BASE}/attachments`, { method: 'POST', headers: { authorization: `Bearer ${this.token}` }, body: form })
      if (res.ok) n++
      else warnings.push(`Could not attach ${a.filename}: ${await readError(res, 'Asana')}`)
    }
    return n
  }

  async file(defect: DefectDraft, attachments: Attachment[], fields: FileFields) {
    const project = fields.target || fields.projectKey
    if (!project) throw new IntegrationError('Choose an Asana project.')
    const task = await this.call<{ gid: string; permalink_url: string }>('/tasks?opt_fields=permalink_url', {
      method: 'POST',
      body: JSON.stringify({ data: { name: defect.title, notes: defectToMarkdown(defect), projects: [project], ...(fields.assignee ? { assignee: fields.assignee } : {}) } }),
    })
    const warnings: string[] = []
    const n = await this.attach(task.gid, attachments, warnings)
    return { key: task.gid, url: task.permalink_url, attachmentsUploaded: n, warnings }
  }

  async search(text: string, fields: FileFields) {
    const project = fields.target || fields.projectKey
    if (!project) return []
    const tasks = await this.call<{ gid: string; name: string; permalink_url: string }[]>(`/projects/${project}/tasks?completed_since=now&opt_fields=name,permalink_url&limit=100`)
    return tasks
      .map((t) => ({ key: t.gid, title: t.name, url: t.permalink_url, status: 'Open', score: similarity(text, t.name) }))
      .filter((t) => t.score > 0.1)
  }

  async statuses(keys: string[]): Promise<IssueStatus[]> {
    const out: IssueStatus[] = []
    for (const key of keys) {
      const t = await this.call<{ completed: boolean }>(`/tasks/${key}?opt_fields=completed`).catch(() => null)
      if (t) out.push({ key, status: t.completed ? 'Completed' : 'Open', resolved: t.completed })
    }
    return out
  }

  async comment(key: string, text: string, attachments: Attachment[] = []) {
    const warnings: string[] = []
    if (attachments.length) await this.attach(key, attachments, warnings)
    await this.call(`/tasks/${key}/stories`, { method: 'POST', body: JSON.stringify({ data: { text } }) })
  }

  async transitions() {
    return [
      { id: 'complete', name: 'Mark complete' },
      { id: 'incomplete', name: 'Mark incomplete' },
    ]
  }

  async transition(key: string, id: string) {
    await this.call(`/tasks/${key}`, { method: 'PUT', body: JSON.stringify({ data: { completed: id === 'complete' } }) })
  }
}
