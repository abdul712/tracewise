import * as db from './db'
import { record } from './audit'
import { deleteSessionMedia } from './media'
import { getSettings } from './settings'

/** Delete sessions older than the retention window, with secure delete of their media. */
export function applyRetention(): number {
  const days = getSettings().enterprise.retentionDays
  if (!days) return 0
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
  const old = db.sessionsBefore(cutoff).filter((s) => s.status === 'ended')
  for (const s of old) {
    db.sessions.remove(s.id)
    deleteSessionMedia(s.id)
  }
  if (old.length) record('retention.delete', `${old.length} sessions`, `Older than ${days} days`)
  return old.length
}
