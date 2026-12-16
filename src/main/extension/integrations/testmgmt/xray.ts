import { connection, http } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

const HOST: Record<string, string> = { global: 'https://xray.cloud.getxray.app', eu: 'https://eu.xray.cloud.getxray.app', us: 'https://us.xray.cloud.getxray.app', au: 'https://au.xray.cloud.getxray.app' }

/** Xray Cloud: one import call creates (or reuses) tests and a test execution with results. */
export class XrayConnector implements TestMgmtConnector {
  private c = connection('xray')
  private host = HOST[this.c.values.region || 'global'] ?? HOST.global

  private async token(): Promise<string> {
    return http<string>('Xray', `${this.host}/api/v2/authenticate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: this.c.values.clientId, client_secret: this.c.secret }),
    })
  }

  async test() {
    try {
      await this.token()
      return { ok: true, message: 'Authenticated with Xray Cloud' }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    // Xray projects are Jira projects; use the Jira connection when available.
    try {
      const { JiraConnector } = await import('@main/integrations/trackers/jira')
      return (await new JiraConnector().meta()).projects
    } catch {
      return []
    }
  }

  async push(input: PushInput) {
    const token = await this.token()
    const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, '+00:00')
    const body = {
      info: {
        project: input.projectKey,
        summary: input.runName,
        description: `Recorded with Tracewise${input.session.environment ? ` on ${input.session.environment}` : ''}.`,
        startDate: iso(input.session.startedAt),
        finishDate: iso(input.session.endedAt ?? Date.now()),
        ...(input.planKey ? { testPlanKey: input.planKey } : {}),
        ...(input.session.environment ? { testEnvironments: [input.session.environment] } : {}),
      },
      tests: input.cases.map((c) => ({
        testInfo: {
          summary: c.title,
          type: 'Manual',
          projectKey: input.projectKey,
          steps: c.steps.map((s) => ({ action: s.action, data: s.data ?? '', result: s.expected })),
        },
        status: c.status === 'passed' ? 'PASSED' : 'FAILED',
      })),
    }
    const r = await http<{ key: string; self?: string }>('Xray', `${this.host}/api/v2/import/execution`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const jira = (await import('@main/integrations/base')).isConnected('jira') ? connection('jira').values.baseUrl?.replace(/\/+$/, '') : undefined
    return { summary: `Created test execution ${r.key} with ${input.cases.length} tests`, url: jira ? `${jira}/browse/${r.key}` : undefined, warnings: [] }
  }
}
