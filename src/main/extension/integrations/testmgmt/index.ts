import type { TestMgmtKind } from '@shared/types'
import { QaseConnector } from './qase'
import { QTestConnector } from './qtest'
import { TestmoConnector } from './testmo'
import { TestRailConnector } from './testrail'
import type { TestMgmtConnector } from './types'
import { XrayConnector } from './xray'
import { ZephyrConnector } from './zephyr'

export function testManagement(kind: TestMgmtKind): TestMgmtConnector {
  switch (kind) {
    case 'xray':
      return new XrayConnector()
    case 'zephyr':
      return new ZephyrConnector()
    case 'testrail':
      return new TestRailConnector()
    case 'qtest':
      return new QTestConnector()
    case 'testmo':
      return new TestmoConnector()
    case 'qase':
      return new QaseConnector()
  }
}
