import { connection, http, trimSlash } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

/** Testmo automation runs: run → thread → appended tests → complete. */
export class TestmoConnector implements TestMgmtConnector {
  private c = connection('testmo')
  private base = `${trimSlash(this.c.values.baseUrl)}/api/v1`

  private call<T>(path: string, body?: unknown): Promise<T> {
    return http<T>('Testmo', `${this.base}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.c.secret}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  }

  async test() {
    try {
      const u = await this.call<{ result: { name: string } }>('/user')
      return { ok: true, message: `Connected as ${u.result.name}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    const r = await this.call<{ result: { id: number; name: string }[] }>('/projects')
    return r.result.map((p) => ({ key: String(p.id), name: p.name }))
  }

  async push(input: PushInput) {
    const run = await this.call<{ id: number }>(`/projects/${input.projectKey}/automation/runs`, { name: input.runName, source: 'tracewise', tags: ['tracewise'] })
    const thread = await this.call<{ id: number }>(`/automation/runs/${run.id}/threads`, {})
    await this.call(`/automation/runs/threads/${thread.id}/append`, {
      tests: input.cases.map((c) => ({
        key: c.id,
        name: c.title,
        folder: input.folder || 'Tracewise',
        status: c.status,
        elapsed: 0,
        artifacts: [],
        fields: [{ type: 3, name: 'Steps', content: c.steps.map((s, i) => `${i + 1}. ${s.action} → ${s.expected}`).join('\n') }],
      })),
    })
    await this.call(`/automation/runs/threads/${thread.id}/complete`, {})
    await this.call(`/automation/runs/${run.id}/complete`, {})
    return { summary: `Submitted automation run ${run.id} with ${input.cases.length} tests`, url: `${trimSlash(this.c.values.baseUrl)}/automation/runs/view/${run.id}`, warnings: [] }
  }
}
