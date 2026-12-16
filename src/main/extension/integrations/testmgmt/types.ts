import type { ConnectionTestResult } from '@shared/api'
import type { Session, TestCase } from '@shared/types'

export interface CaseResult extends TestCase {
  status: 'passed' | 'failed'
}

export interface PushInput {
  session: Session
  cases: CaseResult[]
  projectKey: string
  folder?: string
  planKey?: string
  runName: string
}

export interface PushResult {
  summary: string
  url?: string
  warnings: string[]
}

export interface TestMgmtConnector {
  test(): Promise<ConnectionTestResult>
  projects(): Promise<{ key: string; name: string }[]>
  push(input: PushInput): Promise<PushResult>
}
