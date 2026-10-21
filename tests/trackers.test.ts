import { describe, expect, it } from 'vitest'
import { vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, safeStorage: {} }))
import { defectToAdf, defectToWiki } from '../src/main/integrations/trackers/jira'
import type { DefectDraft } from '../src/shared/types'

const d: DefectDraft = {
  title: 'Order fails',
  summary: 'Placing an order returns 500.',
  stepsToReproduce: ['Open shop', 'Click Place order'],
  expected: 'Order confirmation',
  actual: 'Error toast',
  severity: 'critical',
  environment: 'staging',
}

describe('Jira bodies', () => {
  it('builds valid ADF with an ordered list of steps', () => {
    const adf = defectToAdf(d) as { type: string; content: { type: string; content?: unknown[] }[] }
    expect(adf.type).toBe('doc')
    const list = adf.content.find((n) => n.type === 'orderedList')
    expect(list?.content).toHaveLength(2)
  })
  it('builds wiki markup for Data Center', () => {
    expect(defectToWiki(d)).toContain('# Open shop\n# Click Place order')
  })
})
