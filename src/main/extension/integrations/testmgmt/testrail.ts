import { basic, connection, http, trimSlash } from '@main/integrations/base'
import type { PushInput, TestMgmtConnector } from './types'

/** TestRail: cases in a "Tracewise" section, a run limited to them, and results. */
export class TestRailConnector implements TestMgmtConnector {
  private c = connection('testrail')
  private base = `${trimSlash(this.c.values.baseUrl)}/index.php?/api/v2`
  private auth = basic(this.c.values.user, this.c.secret)

  private call<T>(path: string, body?: unknown): Promise<T> {
    return http<T>('TestRail', `${this.base}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: this.auth, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  async test() {
    try {
      const u = await this.call<{ name: string }>(`get_user_by_email&email=${encodeURIComponent(this.c.values.user)}`)
      return { ok: true, message: `Connected as ${u.name}` }
    } catch (err) {
      return { ok: false, message: (err as Error).message }
    }
  }

  async projects() {
    const r = await this.call<{ projects?: { id: number; name: string }[] } | { id: number; name: string }[]>('get_projects')
    const list = Array.isArray(r) ? r : (r.projects ?? [])
    return list.map((p) => ({ key: String(p.id), name: p.name }))
  }

  private async section(projectId: string, name: string): Promise<{ id: number; suiteId?: number }> {
    const suites = await this.call<{ id: number }[] | { suites: { id: number }[] }>(`get_suites/${projectId}`).catch(() => [])
    const suiteList = Array.isArray(suites) ? suites : suites.suites
    const suiteId = suiteList[0]?.id
    const q = suiteId ? `&suite_id=${suiteId}` : ''
    const r = await this.call<{ sections?: { id: number; name: string }[] } | { id: number; name: string }[]>(`get_sections/${projectId}${q}`)
    const sections = Array.isArray(r) ? r : (r.sections ?? [])
    const found = sections.find((s) => s.name === name)
    if (found) return { id: found.id, suiteId }
    const created = await this.call<{ id: number }>(`add_section/${projectId}`, { name, ...(suiteId ? { suite_id: suiteId } : {}) })
    return { id: created.id, suiteId }
  }

  async push(input: PushInput) {
    const { id: sectionId, suiteId } = await this.section(input.projectKey, input.folder || 'Tracewise')
    const ids: { id: number; status: string; title: string }[] = []
    for (const c of input.cases) {
      const created = await this.call<{ id: number }>(`add_case/${sectionId}`, {
        title: c.title,
        custom_preconds: c.preconditions.join('\n'),
        custom_steps_separated: c.steps.map((s) => ({ content: s.data ? `${s.action}\nData: ${s.data}` : s.action, expected: s.expected })),
      })
      ids.push({ id: created.id, status: c.status, title: c.title })
    }
    const run = await this.call<{ id: number; url: string }>(`add_run/${input.projectKey}`, {
      name: input.runName,
      include_all: false,
      case_ids: ids.map((c) => c.id),
      ...(suiteId ? { suite_id: suiteId } : {}),
      description: 'Recorded with Tracewise',
    })
    await this.call(`add_results_for_cases/${run.id}`, {
      results: ids.map((c) => ({ case_id: c.id, status_id: c.status === 'passed' ? 1 : 5, comment: `Recorded in Tracewise session "${input.session.title}"`, version: input.session.build })),
    })
    return { summary: `Created run R${run.id} with ${ids.length} cases`, url: run.url, warnings: [] }
  }
}
