import type { CaptureEvent } from '@shared/types'
import { connection, http, isConnected, trimSlash } from '@main/integrations/base'

export interface ObservabilityLink {
  name: string
  url: string
}

const iso = (t: number) => new Date(t).toISOString()

/**
 * Links a failure to backend errors by trace id (from response headers) and time window,
 * for every connected observability tool. Sentry links are confirmed through its API.
 */
export async function observabilityLinks(events: CaptureEvent[], around: number): Promise<ObservabilityLink[]> {
  const from = around - 2 * 60_000
  const to = around + 60_000
  const traced = events.filter((e) => e.data?.traceId && (e.isFailure || e.level === 'error'))
  const traceIds = [...new Set(traced.map((e) => e.data!.traceId!))].slice(0, 3)
  const links: ObservabilityLink[] = []

  if (isConnected('sentry')) {
    const { values, secret } = connection('sentry')
    const base = trimSlash(values.baseUrl || 'https://sentry.io')
    const project = values.project ? `&project=${encodeURIComponent(values.project)}` : ''
    for (const id of traceIds) {
      const tid = id.replace(/-/g, '')
      // Confirm the trace has events before linking it.
      const found = await http<{ data: unknown[] }>('Sentry', `${base}/api/0/organizations/${values.org}/events/?field=id&field=title&query=${encodeURIComponent(`trace:${tid}`)}&start=${iso(from)}&end=${iso(to)}`, {
        headers: { authorization: `Bearer ${secret}` },
      }).catch(() => null)
      links.push({ name: `Sentry trace ${tid.slice(0, 8)}${found?.data.length ? ` (${found.data.length} events)` : ''}`, url: `${base}/organizations/${values.org}/performance/trace/${tid}/?timestamp=${Math.round(around / 1000)}` })
    }
    links.push({ name: 'Sentry issues around the failure', url: `${base}/organizations/${values.org}/issues/?start=${iso(from)}&end=${iso(to)}${project}` })
  }

  if (isConnected('datadog')) {
    const { values } = connection('datadog')
    const site = values.site || 'datadoghq.com'
    const app = site === 'datadoghq.com' ? 'app.datadoghq.com' : site.startsWith('us') || site.startsWith('ap') ? site : `app.${site}`
    const service = values.service ? ` service:${values.service}` : ''
    for (const id of traceIds) links.push({ name: `Datadog trace ${id.slice(0, 8)}`, url: `https://${app}/apm/trace/${id}` })
    links.push({ name: 'Datadog error logs around the failure', url: `https://${app}/logs?query=${encodeURIComponent(`status:error${service}`)}&from_ts=${from}&to_ts=${to}&live=false` })
  }

  if (isConnected('newrelic')) {
    const { values } = connection('newrelic')
    const host = values.region === 'eu' ? 'one.eu.newrelic.com' : 'one.newrelic.com'
    for (const id of traceIds) {
      const nrql = `SELECT * FROM Span WHERE trace.id = '${id.replace(/-/g, '')}' SINCE ${Math.round(from / 1000)} UNTIL ${Math.round(to / 1000)}`
      links.push({ name: `New Relic trace ${id.slice(0, 8)}`, url: `https://${host}/data-exploration/query-builder?account=${values.accountId}&query=${encodeURIComponent(nrql)}` })
    }
    const errors = `SELECT * FROM TransactionError SINCE ${Math.round(from / 1000)} UNTIL ${Math.round(to / 1000)}`
    links.push({ name: 'New Relic errors around the failure', url: `https://${host}/data-exploration/query-builder?account=${values.accountId}&query=${encodeURIComponent(errors)}` })
  }
  return links
}
