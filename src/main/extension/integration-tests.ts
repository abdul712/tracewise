import type { ConnectionTestResult } from '@shared/api'
import type { IntegrationId, TestMgmtKind } from '@shared/types'
import { basic, connection, http, trimSlash } from '@main/integrations/base'
import { testMessaging } from './integrations/messaging'
import { listRepos } from './integrations/repos'
import { testManagement } from './integrations/testmgmt'

const ok = (message: string): ConnectionTestResult => ({ ok: true, message })

/** "Test connection" for the integration cards the feature modules provide. */
export const integrationTests: Partial<Record<IntegrationId, () => Promise<ConnectionTestResult>>> = {
  xray: () => testManagement('xray' as TestMgmtKind).test(),
  zephyr: () => testManagement('zephyr' as TestMgmtKind).test(),
  testrail: () => testManagement('testrail' as TestMgmtKind).test(),
  qtest: () => testManagement('qtest' as TestMgmtKind).test(),
  testmo: () => testManagement('testmo' as TestMgmtKind).test(),
  qase: () => testManagement('qase' as TestMgmtKind).test(),
  bitbucket: async () => {
    const repos = await listRepos('bitbucket')
    return ok(`Connected · ${repos.length} repositories`)
  },
  jenkins: async () => {
    const { values, secret } = connection('jenkins')
    const me = await http<{ fullName: string }>('Jenkins', `${trimSlash(values.baseUrl)}/me/api/json`, { headers: { authorization: basic(values.user, secret) } })
    return ok(`Connected as ${me.fullName}`)
  },
  slack: async () => {
    await testMessaging('slack')
    return ok('Test message sent')
  },
  teams: async () => {
    await testMessaging('teams')
    return ok('Test message sent')
  },
  email: async () => {
    await testMessaging('email')
    return ok('Test message sent')
  },
  confluence: async () => {
    const { values, secret } = connection('confluence')
    const sp = await http<{ name: string }>('Confluence', `${trimSlash(values.baseUrl)}/rest/api/space/${encodeURIComponent(values.spaceKey)}`, {
      headers: { authorization: basic(values.email, secret) },
    })
    return ok(`Connected · space "${sp.name}"`)
  },
  notion: async () => {
    const { secret } = connection('notion')
    const me = await http<{ name?: string; bot?: { owner?: unknown } }>('Notion', 'https://api.notion.com/v1/users/me', {
      headers: {
        authorization: `Bearer ${secret}`,
        'Notion-Version': '2022-06-28',
      },
    })
    return ok(`Connected as ${me.name ?? 'integration'}`)
  },
  sharepoint: async () => {
    const { values, secret } = connection('sharepoint')
    const site = await http<{ displayName: string }>('SharePoint', `https://graph.microsoft.com/v1.0/sites/${encodeURIComponent(values.siteId)}`, { headers: { authorization: `Bearer ${secret}` } })
    return ok(`Connected · site "${site.displayName}"`)
  },
  sentry: async () => {
    const { values, secret } = connection('sentry')
    const org = await http<{ name: string }>('Sentry', `${trimSlash(values.baseUrl || 'https://sentry.io')}/api/0/organizations/${values.org}/`, { headers: { authorization: `Bearer ${secret}` } })
    return ok(`Connected · ${org.name}`)
  },
  datadog: async () => {
    connection('datadog')
    return ok('Links will open in your browser; no token is stored.')
  },
  newrelic: async () => {
    connection('newrelic')
    return ok('Links will open in your browser; no token is stored.')
  },
}
