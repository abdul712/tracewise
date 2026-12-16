import type { Defect, TrackerKind } from '@shared/types'
import * as db from '@main/db'
import { bus } from '@main/events'
import { isConnected } from '@main/integrations/base'
import { tracker } from '@main/integrations/trackers'
import { can } from '@main/license'
import { verifyDefect } from './runs'
import { getSettings } from '@main/settings'

let timer: NodeJS.Timeout | null = null
let syncing = false
const listeners = new Set<() => void>()

export function onDefectsChanged(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Two-way status sync: pull each filed defect's tracker status. When a defect moves
 * to resolved, optionally replay its session to verify the fix.
 */
export async function syncNow(): Promise<{ updated: number; verified: number; errors: string[] }> {
  if (syncing || !can('twoWaySync')) return { updated: 0, verified: 0, errors: [] }
  syncing = true
  const errors: string[] = []
  let updated = 0
  let verified = 0
  try {
    const filed = db.defects.list().filter((d) => d.status === 'filed' && d.tracker && d.trackerKey)
    const byTracker = new Map<TrackerKind, Defect[]>()
    for (const d of filed) byTracker.set(d.tracker!, [...(byTracker.get(d.tracker!) ?? []), d])
    const toVerify: Defect[] = []
    for (const [kind, defects] of byTracker) {
      if (!isConnected(kind)) continue
      try {
        const statuses = await tracker(kind).statuses(defects.map((d) => d.trackerKey!))
        for (const st of statuses) {
          const d = defects.find((x) => x.trackerKey === st.key)
          if (!d) continue
          const becameResolved = st.resolved && !d.trackerResolved
          if (d.trackerStatus !== st.status || d.trackerResolved !== st.resolved) {
            const next = { ...d, trackerStatus: st.status, trackerResolved: st.resolved, lastSyncedAt: Date.now() }
            // A reopened issue gets verified again on its next resolve.
            if (!st.resolved) delete next.verification
            db.defects.save(next)
            updated++
            if (becameResolved) toVerify.push(next)
          } else db.defects.save({ ...d, lastSyncedAt: Date.now() })
        }
      } catch (err) {
        errors.push(`${kind}: ${(err as Error).message}`)
      }
    }
    const s = getSettings().sync
    if (s.verifyOnResolve && can('fixVerification')) {
      for (const d of toVerify) {
        if (d.verification) continue
        try {
          await verifyDefect(d.id)
          verified++
        } catch (err) {
          errors.push(`Verify ${d.trackerKey}: ${(err as Error).message}`)
        }
      }
    }
  } finally {
    syncing = false
    for (const l of listeners) l()
  }
  return { updated, verified, errors }
}

/** Change an issue's status from Tracewise (the other direction of the sync). */
export async function setTrackerStatus(defectId: string, transitionId: string) {
  const d = db.defects.get(defectId)
  if (!d?.tracker || !d.trackerKey) throw new Error('This defect is not filed.')
  await tracker(d.tracker).transition(d.trackerKey, transitionId)
  await syncNow()
}

export function startSync() {
  if (timer) clearInterval(timer)
  const s = getSettings().sync
  if (!s.enabled) return
  timer = setInterval(() => void syncNow(), Math.max(1, s.intervalMin) * 60_000)
  setTimeout(() => void syncNow(), 15_000)
}

bus.onEvent('defect.filed', () => {
  for (const l of listeners) l()
})
