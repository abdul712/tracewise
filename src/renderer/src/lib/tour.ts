import { useSyncExternalStore } from 'react'

/** Steps of the product tour. Each points at an element with a matching data-tour attribute. */
export const TOUR_STEPS = [
  { target: 'new-session', title: 'Record a session', body: 'Start here. Tracewise opens a real browser and records every step, screenshot, console error and network call.' },
  { target: 'search', title: 'Search and commands', body: 'Press Ctrl+K (⌘K on a Mac) to find sessions, open any screen, search the guides and run commands.' },
  { target: 'nav-sessions', title: 'Your sessions', body: 'Every recording is here. Open one to review steps, test cases, the script, video, replay and defects.' },
  { target: 'nav-defects', title: 'Defects', body: 'All drafted and filed defects. Sync their status with your tracker and re-test fixes.' },
  { target: 'nav-suites', title: 'Regression suites', body: 'Group passed sessions and replay them together, from the app or from CI.' },
  { target: 'nav-reports', title: 'Reports', body: 'Dashboards for pass rate, defects by severity, replay health and coverage.' },
  { target: 'nav-help', title: 'Help and guides', body: 'Step-by-step guides for every feature. Press F1 at any time, or click a ? button next to a screen title.' },
  { target: 'nav-settings', title: 'Settings', body: 'Connect an AI model and your tracker here. Then you are ready to record your first session.' },
] as const

let index: number | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const tour = {
  start() {
    index = 0
    emit()
  },
  go(i: number) {
    index = i >= 0 && i < TOUR_STEPS.length ? i : null
    emit()
  },
  end() {
    index = null
    emit()
  },
}

export function useTourStep(): number | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => index,
  )
}
