import { connection, http, trimSlash } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

/** Tricentis qTest Manager: test cases, test runs and test logs. */
export class QTestConnector implements TestMgmtConnector {
  private c = connection('qtest')
  private base = `${trimSlash(this.c.values.baseUrl)}/api/v3`

  private call<T>(path: string, body?: unknown): Promise<T> {
    const token = this.c.secret.startsWith('Bearer ') ? this.c.secret : `Bearer ${this.c.secret}`
    return http<T>('qTest', `${this.base}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  }

  async test() {
    try {
      const ps = await this.call<unknown[]>('/projects')
      return { ok: true, message: `Connected · ${ps.length} projects` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    const ps = await this.call<{ id: number; name: string }[]>('/projects')
    return ps.map((p) => ({ key: String(p.id), name: p.name }))
  }

  async push(input: PushInput) {
    const p = input.projectKey
    const warnings: string[] = []
    const cycle = await this.call<{ id: number }>(`/projects/${p}/test-cycles?parentId=0&parentType=root`, { name: input.runName, description: 'Recorded with Tracewise' })
    for (const c of input.cases) {
      try {
        const tc = await this.call<{ id: number }>(`/projects/${p}/test-cases`, {
          name: c.title,
          precondition: c.preconditions.join('\n'),
          test_steps: c.steps.map((s, i) => ({ description: s.action, expected: s.expected, order: i + 1 })),
        })
        const run = await this.call<{ id: number }>(`/projects/${p}/test-runs?parentId=${cycle.id}&parentType=test-cycle`, { name: c.title, test_case: { id: tc.id } })
        const now = new Date().toISOString()
        await this.call(`/projects/${p}/test-runs/${run.id}/auto-test-logs`, {
          name: c.title,
          status: c.status === 'passed' ? 'PASS' : 'FAIL',
          exe_start_date: new Date(input.session.startedAt).toISOString(),
          exe_end_date: input.session.endedAt ? new Date(input.session.endedAt).toISOString() : now,
          automation_content: `tracewise:${input.session.id}`,
        })
      } catch (err) {
        warnings.push(`${c.title}: ${(err as Error).message}`)
      }
    }
    return { summary: `Created test cycle with ${input.cases.length - warnings.length} runs`, warnings }
  }
}
