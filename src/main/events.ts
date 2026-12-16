import { EventEmitter } from 'node:events'
import type { Defect, NotifyEvent, Run, Session, Step } from '@shared/types'

export interface DomainEvents {
  'session.started': Session
  'session.ended': Session
  'step.recorded': Step
  'step.failed': Step
  'defect.filed': Defect
  'run.finished': Run
  'verification.finished': { defect: Defect; run: Run }
  'export.created': { sessionId: string; format: string; path?: string; target?: string }
}

class Bus extends EventEmitter {
  emitEvent<K extends keyof DomainEvents>(name: K, payload: DomainEvents[K]) {
    this.emit(name, payload)
    this.emit('*', name, payload)
  }
  onEvent<K extends keyof DomainEvents>(name: K, fn: (payload: DomainEvents[K]) => void) {
    this.on(name, fn)
    return () => this.off(name, fn)
  }
}

/** Domain events consumed by notifications, webhooks, plugins, the audit log and the REST API. */
export const bus = new Bus()
bus.setMaxListeners(50)

export const NOTIFY_EVENTS: NotifyEvent[] = ['session.ended', 'defect.filed', 'run.finished', 'verification.finished']
