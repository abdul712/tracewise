import type { CaptureEvent, Session, Step } from '../src/shared/types'

export const session: Session = {
  id: 's1',
  projectId: null,
  title: 'Checkout flow',
  type: 'scripted',
  startUrl: 'https://shop.example.com/',
  environment: 'staging',
  build: '1.4.2',
  status: 'ended',
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_090_000,
  browser: { channel: 'chrome', version: '131.0', userAgent: 'UA', os: 'macOS 15', viewport: { width: 1440, height: 900 } },
}

let n = 0
export function step(partial: Partial<Step> & Pick<Step, 'action'>): Step {
  const index = n++
  return {
    id: `step-${index}`,
    sessionId: 's1',
    index,
    description: partial.description ?? partial.action,
    locators: [],
    url: 'https://shop.example.com/',
    status: 'passed',
    flags: [],
    timestamp: 1_700_000_000_000 + index * 1000,
    ...partial,
  }
}

export function resetSteps() {
  n = 0
}

export function event(partial: Partial<CaptureEvent>): CaptureEvent {
  return {
    id: `e-${Math.random()}`,
    sessionId: 's1',
    kind: 'network',
    level: 'error',
    text: 'POST https://shop.example.com/api/orders → 500',
    data: { method: 'POST', url: 'https://shop.example.com/api/orders', status: 500 },
    isFailure: true,
    timestamp: 1_700_000_005_000,
    ...partial,
  }
}
