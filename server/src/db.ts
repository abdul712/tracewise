import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const file = process.env.DATABASE_PATH ?? './data/tracewise.db'
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })

export const db = new DatabaseSync(file)
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, config TEXT NOT NULL DEFAULT '{}', sso TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass_hash TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (workspace_id, user_id));
CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, email TEXT NOT NULL, role TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, public INTEGER NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS share_images (share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE, image_id TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (share_id, image_id));
CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE, step_id TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guest_reports (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_ws ON audit(workspace_id, at);
CREATE TABLE IF NOT EXISTS licenses (id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, email TEXT NOT NULL, edition TEXT NOT NULL, seats INTEGER NOT NULL, exp INTEGER, status TEXT NOT NULL DEFAULT 'active', source TEXT, order_id TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS activations (license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE CASCADE, machine_id TEXT NOT NULL, version TEXT, os TEXT, active INTEGER NOT NULL DEFAULT 1, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, PRIMARY KEY (license_id, machine_id));
`)

export type Row = Record<string, unknown>

export const one = <T = Row>(sql: string, ...params: unknown[]) => db.prepare(sql).get(...(params as never[])) as T | undefined
export const all = <T = Row>(sql: string, ...params: unknown[]) => db.prepare(sql).all(...(params as never[])) as T[]
export const run = (sql: string, ...params: unknown[]) => db.prepare(sql).run(...(params as never[]))
