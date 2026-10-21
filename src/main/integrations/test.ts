import type { ConnectionTestResult } from '@shared/api'
import { INTEGRATIONS, integration } from '@shared/integrations'
import type { IntegrationId, TrackerKind } from '@shared/types'
import { isProBuild, pro, ProOnlyError } from '../pro'
import { tracker } from './trackers'

const ok = (message: string): ConnectionTestResult => ({ ok: true, message })

/** "Test connection" for every connector card. */
export async function testIntegration(id: IntegrationId): Promise<ConnectionTestResult> {
  const def = integration(id)
  try {
    if (def.categories.includes('tracker')) return await tracker(id as TrackerKind).test()
    const proTest = pro.integrationTests?.[id]
    if (proTest) return await proTest()
    switch (id) {
      case 'githubactions':
      case 'gitlabci':
      case 'bitbucketpipelines':
        return ok('Templates are included in every exported project.')
      default:
        if (def.edition !== 'community' && !isProBuild) return { ok: false, message: new ProOnlyError(`The ${def.name} integration`).message }
        return { ok: false, message: `No test for ${def.name}` }
    }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

export const INTEGRATION_IDS = INTEGRATIONS.map((i) => i.id)
