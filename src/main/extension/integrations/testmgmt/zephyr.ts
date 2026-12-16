import { connection, http, trimSlash } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

/** Zephyr Scale Cloud: test cases with steps, a test cycle, and one execution per case. */
export class ZephyrConnector implements TestMgmtConnector {
  private c = connection('zephyr')
  private base = trimSlash(this.c.values.baseUrl || 'https://api.zephyrscale.smartbear.com/v2')

  private call<T>(path: string, init: RequestInit = {}): Promise<T> {
    return http<T>('Zephyr Scale', `${this.base}${path}`, { ...init, headers: { authorization: `Bearer ${this.c.secret}`, 'content-type': 'application/json', ...(init.headers ?? {}) } })
  }

  async test() {
    try {
      await this.call('/healthcheck')
      return { ok: true, message: 'Connected to Zephyr Scale' }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    const r = await this.call<{ values: { key: string; id: number }[] }>('/projects?maxResults=100')
    return r.values.map((p) => ({ key: p.key, name: p.key }))
  }

  async push(input: PushInput) {
    const warnings: string[] = []
    const cycle = await this.call<{ key: string }>('/testcycles', {
      method: 'POST',
      body: JSON.stringify({ projectKey: input.projectKey, name: input.runName, description: 'Recorded with Tracewise' }),
    })
    for (const c of input.cases) {
      try {
        const tc = await this.call<{ key: string }>('/testcases', {
          method: 'POST',
          body: JSON.stringify({ projectKey: input.projectKey, name: c.title, precondition: c.preconditions.join('\n'), labels: ['tracewise'] }),
        })
        await this.call(`/testcases/${tc.key}/teststeps`, {
          method: 'POST',
          body: JSON.stringify({ mode: 'OVERWRITE', items: c.steps.map((s) => ({ inline: { description: s.action, testData: s.data ?? '', expectedResult: s.expected } })) }),
        })
        await this.call('/testexecutions', {
          method: 'POST',
          body: JSON.stringify({ projectKey: input.projectKey, testCaseKey: tc.key, testCycleKey: cycle.key, statusName: c.status === 'passed' ? 'Pass' : 'Fail', environmentName: input.session.environment }),
        })
      } catch (err) {
        warnings.push(`${c.title}: ${(err as Error).message}`)
      }
    }
    return { summary: `Created test cycle ${cycle.key} with ${input.cases.length - warnings.length} executions`, warnings }
  }
}
