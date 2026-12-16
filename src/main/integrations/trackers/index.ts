import { INTEGRATIONS } from '@shared/integrations'
import type { TrackerKind } from '@shared/types'
import { ext } from '../../features'
import { GitHubConnector } from './github'
import { JiraConnector } from './jira'
import { LinearConnector } from './linear'
import type { TrackerConnector } from './types'

const integration = (id: TrackerKind) => INTEGRATIONS.find((i) => i.id === id)

/** Built-in trackers. The feature modules add GitLab, Azure DevOps, YouTrack, ClickUp and Asana. */
const FACTORIES: Partial<Record<TrackerKind, () => TrackerConnector>> = {
  jira: () => new JiraConnector(),
  github: () => new GitHubConnector(),
  linear: () => new LinearConnector(),
}

const extra = new Map<string, () => TrackerConnector>()

/** Plugins can register additional trackers. */
export function registerTracker(id: string, factory: () => TrackerConnector) {
  extra.set(id, factory)
}

export function tracker(kind: TrackerKind | string): TrackerConnector {
  const f = FACTORIES[kind as TrackerKind] ?? ext.trackers[kind] ?? extra.get(kind)
  if (!f) throw new Error(`Unknown tracker ${kind}`)
  return f()
}
