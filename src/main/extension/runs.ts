import { randomUUID } from 'node:crypto'
import { buildPlan } from '@shared/codegen'
import type { Defect, ID, Run, RunStatus, Suite } from '@shared/types'
import { gateway } from '@main/ai'
import { record } from '@main/audit'
import * as db from '@main/db'
import { bus } from '@main/events'
import { tracker } from '@main/integrations/trackers'
import { can, requireFeature } from '@main/license'
import { readMedia } from '@main/media'
import { replaySession } from './replay'
import { getSecret, hasSecret, removeSecret, setSecret } from '@main/secrets'
import { getSettings } from '@main/settings'

const envAccount = (name: string) => `env:${name}`

/** Secret env vars a session needs to replay, and whether each one is stored. */
export function replaySecrets(sessionId: ID): { name: string; stored: boolean }[] {
  const session = db.sessions.get(sessionId)
  if (!session) return []
  const plan = buildPlan(session, db.steps.bySession(sessionId), { locatorOrder: getSettings().script.locatorOrder, naming: 'camel', dataDriven: false })
  return plan.envVars.map((name) => ({ name, stored: hasSecret(envAccount(name)) }))
}

export function setReplaySecret(name: string, value: string | null) {
  if (value === null) removeSecret(envAccount(name))
  else setSecret(envAccount(name), value)
}

function secretsFor(sessionId: ID): Record<string, string> {
  return Object.fromEntries(replaySecrets(sessionId).map(({ name }) => [name, getSecret(envAccount(name)) ?? '']).filter(([, v]) => v))
}

const running = new Set<ID>()

function options(kind: Run['kind'], extra: Partial<Parameters<typeof replaySession>[2]> = {}) {
  const s = getSettings()
  return {
    settings: s,
    attempts: s.replay.attempts,
    heal: s.replay.heal,
    aiHeal: s.replay.aiHeal && can('selfHealing') && gateway.hasModel('heal'),
    headless: s.replay.headless,
    secrets: {},
    failOnErrors: true,
    kind,
    aiPick: async (prompt: string) => (await gateway.run('heal', [{ type: 'text', text: prompt }])).text,
    ...extra,
  }
}

/** Replay one session N times; flags flaky steps and proposes healed locators. */
export async function replay(sessionId: ID, opts: { attempts?: number; headless?: boolean } = {}): Promise<Run> {
  requireFeature('replay')
  if (running.has(sessionId)) throw new Error('This session is already replaying.')
  const session = db.sessions.get(sessionId)
  if (!session) throw new Error('Session not found.')
  running.add(sessionId)
  try {
    const run = await replaySession(session, db.steps.bySession(sessionId), { ...options('replay'), secrets: secretsFor(sessionId), ...(opts.attempts ? { attempts: opts.attempts } : {}), ...(opts.headless !== undefined ? { headless: opts.headless } : {}) })
    finish(run)
    return run
  } finally {
    running.delete(sessionId)
  }
}

function finish(run: Run) {
  db.runs.save(run)
  if (run.sessionId) {
    const s = db.sessions.get(run.sessionId)
    if (s) db.sessions.save({ ...s, lastReplay: { runId: run.id, status: run.status, at: run.endedAt ?? Date.now() } })
    for (const id of run.flakySteps) {
      const step = db.steps.get(id)
      if (step && !step.flaky) db.steps.save({ ...step, flaky: true })
    }
  }
  bus.emitEvent('run.finished', run)
}

/** Accept healed locators: they become each step's preferred locator. */
export function acceptHealing(runId: ID, stepIds?: ID[]) {
  const run = db.runs.get(runId)
  if (!run) throw new Error('Run not found.')
  for (const h of run.healed) {
    if (stepIds && !stepIds.includes(h.stepId)) continue
    const step = db.steps.get(h.stepId)
    if (!step) continue
    db.steps.save({ ...step, healedFrom: h.from, locators: [h.to, ...step.locators.filter((l) => JSON.stringify(l) !== JSON.stringify(h.to))] })
    h.accepted = true
  }
  db.runs.save(run)
  record('replay.heal.accept', runId, `${run.healed.filter((h) => h.accepted).length} locators`)
}

// ---------- Suites ----------

export function saveSuite(suite: Partial<Suite> & { name: string }): Suite {
  requireFeature('suites')
  const s: Suite = { id: suite.id || randomUUID(), name: suite.name, projectId: suite.projectId ?? null, sessionIds: suite.sessionIds ?? [], autoAdd: suite.autoAdd ?? false, createdAt: suite.createdAt ?? Date.now(), lastRun: suite.lastRun }
  db.suites.save(s)
  return s
}

/** The regression suite grows from passed sessions. */
export function autoAddToSuites(sessionId: ID) {
  const session = db.sessions.get(sessionId)
  if (!session || (session.failureCount ?? 0) > 0 || !can('suites')) return
  for (const suite of db.suites.list()) {
    if (!suite.autoAdd || suite.sessionIds.includes(sessionId)) continue
    if (suite.projectId && suite.projectId !== session.projectId) continue
    db.suites.save({ ...suite, sessionIds: [...suite.sessionIds, sessionId] })
  }
}

export async function runSuite(suiteId: ID): Promise<Run> {
  requireFeature('suites')
  const suite = db.suites.get(suiteId)
  if (!suite) throw new Error('Suite not found.')
  const parent: Run = { id: randomUUID(), kind: 'suite', suiteId, attempts: 1, status: 'running', startedAt: Date.now(), results: [], flakySteps: [], healed: [], children: [] }
  db.runs.save(parent)
  bus.emit('run.progress', parent)
  for (const sessionId of suite.sessionIds) {
    const session = db.sessions.get(sessionId)
    if (!session) continue
    const child = await replaySession(session, db.steps.bySession(sessionId), { ...options('replay', { suiteId }), secrets: secretsFor(sessionId) })
    finish(child)
    parent.children!.push(child.id)
    parent.flakySteps.push(...child.flakySteps)
    db.runs.save(parent)
    bus.emit('run.progress', parent)
  }
  const kids = parent.children!.map((id) => db.runs.get(id)!).filter(Boolean)
  parent.status = kids.some((k) => k.status === 'failed' || k.status === 'error') ? 'failed' : kids.some((k) => k.status === 'flaky') ? 'flaky' : 'passed'
  parent.endedAt = Date.now()
  db.runs.save(parent)
  db.suites.save({ ...suite, lastRun: { runId: parent.id, status: parent.status, at: parent.endedAt } })
  bus.emitEvent('run.finished', parent)
  return parent
}

// ---------- Fix verification ----------

/**
 * Re-run the defect's session up to the failing step. Passing means the fix holds.
 * The result is commented on the tracker issue, with the failure screenshot when it still fails.
 */
export async function verifyDefect(defectId: ID): Promise<Run> {
  requireFeature('fixVerification')
  const defect = db.defects.get(defectId)
  if (!defect) throw new Error('Defect not found.')
  const session = db.sessions.get(defect.sessionId)
  if (!session) throw new Error('The defect’s session was deleted.')
  const steps = db.steps.bySession(session.id)
  // Stop at the last real action at or before the defect's step.
  const idx = defect.stepId ? steps.findIndex((s) => s.id === defect.stepId) : steps.length - 1
  const untilStepId = steps
    .slice(0, idx + 1)
    .reverse()
    .find((s) => !['note', 'screenshot', 'voice', 'fail'].includes(s.action))?.id
  const run = await replaySession(session, steps, { ...options('verify', { defectId, untilStepId }), attempts: 1, secrets: secretsFor(session.id) })
  finish(run)
  const verification: Defect['verification'] = { status: run.status, runId: run.id, at: Date.now() }
  if (getSettings().sync.commentResults && defect.tracker && defect.trackerKey) {
    const failed = run.results.find((r) => r.status === 'failed')
    const text =
      run.status === 'passed'
        ? `✅ Tracewise fix verification passed. The recorded steps (${run.results.filter((r) => r.status !== 'skipped').length}) replayed without the original failure.`
        : `❌ Tracewise fix verification ${run.status}. ${failed ? `Step ${failed.index + 1} "${failed.description}" failed: ${failed.error}` : run.error ?? ''}`
    const shot = failed?.screenshotId ? readMedia(failed.screenshotId) : null
    try {
      await tracker(defect.tracker).comment(defect.trackerKey, text, shot ? [{ filename: 'verification-failure.jpg', mime: shot.item.mime, data: shot.data }] : [])
      verification.commented = true
    } catch {
      verification.commented = false
    }
  }
  const updated = { ...defect, verification }
  db.defects.save(updated)
  record('defect.verify', defect.trackerKey ?? defect.id, run.status)
  bus.emitEvent('verification.finished', { defect: updated, run })
  return run
}

export function isTerminal(status: RunStatus) {
  return !['queued', 'running'].includes(status)
}
