import { existsSync } from 'node:fs'
import initSqlJs, { type Database } from 'sql.js'
import type { AuditEntry, CaptureEvent, Defect, ID, MediaItem, Project, Run, Session, Step, Suite, UsageRecord } from '@shared/types'
import { readEncrypted, userPath, writeEncrypted } from './vault'

/**
 * Local SQLite database (sql.js / WebAssembly, no native build step).
 * The whole file is encrypted at rest and flushed shortly after each write.
 */
let db: Database
let saveTimer: NodeJS.Timeout | null = null
const dbFile = () => userPath('tracewise.db.enc')

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, created_at INTEGER, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, project_id TEXT, started_at INTEGER, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS steps (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, idx INTEGER, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS steps_session ON steps(session_id, idx);
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ts INTEGER, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_session ON events(session_id, ts);
CREATE TABLE IF NOT EXISTS defects (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, created_at INTEGER, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS defects_session ON defects(session_id);
CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS media_session ON media(session_id);
CREATE TABLE IF NOT EXISTS usage (id TEXT PRIMARY KEY, ts INTEGER, session_id TEXT, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, session_id TEXT, suite_id TEXT, started_at INTEGER, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS runs_session ON runs(session_id, started_at);
CREATE TABLE IF NOT EXISTS suites (id TEXT PRIMARY KEY, created_at INTEGER, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, at INTEGER, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`

export async function openDb(): Promise<void> {
  const SQL = await initSqlJs({ locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`) })
  db = existsSync(dbFile()) ? new SQL.Database(readEncrypted(dbFile())) : new SQL.Database()
  db.run(SCHEMA)
  db.run(`INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')`)
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushDb, 400)
}

export function flushDb(): void {
  if (!db) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  writeEncrypted(dbFile(), Buffer.from(db.export()))
}

function all<T>(sql: string, params: (string | number | null)[] = []): T[] {
  const stmt = db.prepare(sql)
  stmt.bind(params)
  const rows: T[] = []
  while (stmt.step()) rows.push(JSON.parse(stmt.get()[0] as string) as T)
  stmt.free()
  return rows
}

function run(sql: string, params: (string | number | null)[]) {
  db.run(sql, params)
  scheduleSave()
}

// ---------- projects ----------
export const projects = {
  list: () => all<Project>('SELECT json FROM projects ORDER BY created_at'),
  save: (p: Project) => run('INSERT OR REPLACE INTO projects (id, created_at, json) VALUES (?, ?, ?)', [p.id, p.createdAt, JSON.stringify(p)]),
  remove: (id: ID) => run('DELETE FROM projects WHERE id = ?', [id]),
}

// ---------- sessions ----------
export const sessions = {
  list: () => all<Session>('SELECT json FROM sessions ORDER BY started_at DESC'),
  get: (id: ID) => all<Session>('SELECT json FROM sessions WHERE id = ?', [id])[0] ?? null,
  save: (s: Session) =>
    run('INSERT OR REPLACE INTO sessions (id, project_id, started_at, json) VALUES (?, ?, ?, ?)', [s.id, s.projectId, s.startedAt, JSON.stringify(s)]),
  remove: (id: ID) => {
    for (const t of ['steps', 'events', 'defects', 'media', 'runs']) db.run(`DELETE FROM ${t} WHERE session_id = ?`, [id])
    run('DELETE FROM sessions WHERE id = ?', [id])
  },
}

export const steps = {
  bySession: (sessionId: ID) => all<Step>('SELECT json FROM steps WHERE session_id = ? ORDER BY idx', [sessionId]),
  get: (id: ID) => all<Step>('SELECT json FROM steps WHERE id = ?', [id])[0] ?? null,
  save: (s: Step) => run('INSERT OR REPLACE INTO steps (id, session_id, idx, json) VALUES (?, ?, ?, ?)', [s.id, s.sessionId, s.index, JSON.stringify(s)]),
  remove: (id: ID) => run('DELETE FROM steps WHERE id = ?', [id]),
  count: () => (db.exec('SELECT COUNT(*) FROM steps')[0]?.values[0][0] as number) ?? 0,
}

export const events = {
  bySession: (sessionId: ID) => all<CaptureEvent>('SELECT json FROM events WHERE session_id = ? ORDER BY ts', [sessionId]),
  save: (e: CaptureEvent) => run('INSERT OR REPLACE INTO events (id, session_id, ts, json) VALUES (?, ?, ?, ?)', [e.id, e.sessionId, e.timestamp, JSON.stringify(e)]),
}

export const defects = {
  list: () => all<Defect>('SELECT json FROM defects ORDER BY created_at DESC'),
  bySession: (sessionId: ID) => all<Defect>('SELECT json FROM defects WHERE session_id = ? ORDER BY created_at', [sessionId]),
  get: (id: ID) => all<Defect>('SELECT json FROM defects WHERE id = ?', [id])[0] ?? null,
  save: (d: Defect) => run('INSERT OR REPLACE INTO defects (id, session_id, created_at, json) VALUES (?, ?, ?, ?)', [d.id, d.sessionId, d.createdAt, JSON.stringify(d)]),
  remove: (id: ID) => run('DELETE FROM defects WHERE id = ?', [id]),
}

export const media = {
  bySession: (sessionId: ID) => all<MediaItem>('SELECT json FROM media WHERE session_id = ?', [sessionId]),
  get: (id: ID) => all<MediaItem>('SELECT json FROM media WHERE id = ?', [id])[0] ?? null,
  save: (m: MediaItem) => run('INSERT OR REPLACE INTO media (id, session_id, json) VALUES (?, ?, ?)', [m.id, m.sessionId, JSON.stringify(m)]),
}

export const usage = {
  list: (since = 0) => all<UsageRecord>('SELECT json FROM usage WHERE ts >= ? ORDER BY ts DESC', [since]),
  save: (u: UsageRecord) => run('INSERT INTO usage (id, ts, session_id, json) VALUES (?, ?, ?, ?)', [u.id, u.timestamp, u.sessionId ?? null, JSON.stringify(u)]),
}

export const runs = {
  list: (limit = 200) => all<Run>('SELECT json FROM runs ORDER BY started_at DESC LIMIT ?', [limit]),
  bySession: (sessionId: ID) => all<Run>('SELECT json FROM runs WHERE session_id = ? ORDER BY started_at DESC', [sessionId]),
  bySuite: (suiteId: ID) => all<Run>('SELECT json FROM runs WHERE suite_id = ? ORDER BY started_at DESC', [suiteId]),
  get: (id: ID) => all<Run>('SELECT json FROM runs WHERE id = ?', [id])[0] ?? null,
  save: (r: Run) => run('INSERT OR REPLACE INTO runs (id, session_id, suite_id, started_at, json) VALUES (?, ?, ?, ?, ?)', [r.id, r.sessionId ?? null, r.suiteId ?? null, r.startedAt, JSON.stringify(r)]),
}

export const suites = {
  list: () => all<Suite>('SELECT json FROM suites ORDER BY created_at'),
  get: (id: ID) => all<Suite>('SELECT json FROM suites WHERE id = ?', [id])[0] ?? null,
  save: (s: Suite) => run('INSERT OR REPLACE INTO suites (id, created_at, json) VALUES (?, ?, ?)', [s.id, s.createdAt, JSON.stringify(s)]),
  remove: (id: ID) => run('DELETE FROM suites WHERE id = ?', [id]),
}

export const audit = {
  list: (since = 0) => all<AuditEntry>('SELECT json FROM audit WHERE at >= ? ORDER BY at DESC', [since]),
  add: (e: AuditEntry) => run('INSERT INTO audit (id, at, json) VALUES (?, ?, ?)', [e.id, e.at, JSON.stringify(e)]),
}

/** Sessions that ended before a cutoff (retention policy). */
export function sessionsBefore(cutoff: number): Session[] {
  return all<Session>('SELECT json FROM sessions WHERE started_at < ?', [cutoff])
}
