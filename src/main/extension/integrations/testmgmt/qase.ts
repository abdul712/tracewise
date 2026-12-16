import { connection, http } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

const BASE = 'https://api.qase.io/v1'

/** Qase: cases, a run, results, then complete the run. */
export class QaseConnector implements TestMgmtConnector {
  private c = connection('qase')

  private async call<T>(path: string, body?: unknown): Promise<T> {
    const r = await http<{ status: boolean; result: T; errorMessage?: string }>('Qase', `${BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Token: this.c.secret, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    return r.result
  }

  async test() {
    try {
      await this.call('/project?limit=1')
      return { ok: true, message: 'Connected to Qase' }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    const r = await this.call<{ entities: { code: string; title: string }[] }>('/project?limit=100')
    return r.entities.map((p) => ({ key: p.code, name: p.title }))
  }

  async push(input: PushInput) {
    const code = input.projectKey
    const ids: { id: number; status: string }[] = []
    for (const c of input.cases) {
      const r = await this.call<{ id: number }>(`/case/${code}`, {
        title: c.title,
        preconditions: c.preconditions.join('\n'),
        automation: 0,
        steps: c.steps.map((s) => ({ action: s.action, data: s.data ?? '', expected_result: s.expected })),
      })
      ids.push({ id: r.id, status: c.status })
    }
    const run = await this.call<{ id: number }>(`/run/${code}`, { title: input.runName, cases: ids.map((c) => c.id), description: 'Recorded with Tracewise' })
    for (const c of ids) await this.call(`/result/${code}/${run.id}`, { case_id: c.id, status: c.status })
    await this.call(`/run/${code}/${run.id}/complete`, {})
    return { summary: `Created run ${run.id} with ${ids.length} cases`, url: `https://app.qase.io/run/${code}/dashboard/${run.id}`, warnings: [] }
  }
}
