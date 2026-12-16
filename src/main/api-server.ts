import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { generateScript } from '@shared/codegen'
import type { ScriptFramework } from '@shared/types'
import { searchSessions } from './artifacts'
import * as db from './db'
import { bus } from './events'
import { renderExport, type ExportFormat } from './exports'
import { pro, ProOnlyError } from './pro'

const runs = () => {
  if (!pro.runs) throw new ProOnlyError('Replay and regression suites')
  return pro.runs
}
import { getSecret, setSecret } from './secrets'
import { getSettings } from './settings'

let server: Server | null = null
const TOKEN = 'api:token'

/** The bearer token for the local API, created on first use. */
export function apiToken(): string {
  let t = getSecret(TOKEN)
  if (!t) {
    t = `tw_${randomBytes(24).toString('base64url')}`
    setSecret(TOKEN, t)
  }
  return t
}

export function rotateApiToken(): string {
  const t = `tw_${randomBytes(24).toString('base64url')}`
  setSecret(TOKEN, t)
  return t
}

function authorized(req: IncomingMessage): boolean {
  const header = req.headers.authorization ?? ''
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ''))
  const want = Buffer.from(apiToken())
  return given.length === want.length && timingSafeEqual(given, want)
}

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(type === 'application/json' ? JSON.stringify(body) : (body as Buffer | string))
}

const MAX_BODY = 1024 * 1024

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new Error('Request body is too large.')
    chunks.push(c as Buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

/** Session bundle without media payloads (screenshots stay local). */
function bundle(id: string) {
  const session = db.sessions.get(id)
  if (!session) return null
  return { session, steps: db.steps.bySession(id), events: db.events.bySession(id), defects: db.defects.bySession(id), runs: db.runs.bySession(id).slice(0, 10) }
}

type Route = { method: string; pattern: RegExp; handle: (m: RegExpMatchArray, req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void> | void }

const routes: Route[] = [
  { method: 'GET', pattern: /^\/api\/v1\/health$/, handle: (_m, _q, res) => send(res, 200, { ok: true, version: process.env.npm_package_version ?? 'app' }) },
  { method: 'GET', pattern: /^\/api\/v1\/sessions$/, handle: (_m, _q, res) => send(res, 200, db.sessions.list()) },
  {
    method: 'GET',
    pattern: /^\/api\/v1\/sessions\/([\w-]+)$/,
    handle: (m, _q, res) => {
      const b = bundle(m[1])
      return b ? send(res, 200, b) : send(res, 404, { error: 'Session not found' })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/v1\/sessions\/([\w-]+)\/script$/,
    handle: (m, _q, res, url) => {
      const session = db.sessions.get(m[1])
      if (!session) return send(res, 404, { error: 'Session not found' })
      const fw = (url.searchParams.get('framework') as ScriptFramework) || getSettings().script.framework
      const out = generateScript(session, db.steps.bySession(session.id), { ...getSettings().script, framework: fw })
      send(res, 200, { framework: fw, main: out.main, files: url.searchParams.get('project') ? out.project : out.files, envVars: out.envVars })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/v1\/sessions\/([\w-]+)\/report$/,
    handle: async (m, _q, res, url) => {
      const format = (url.searchParams.get('format') ?? 'html') as ExportFormat
      if (!['html', 'pdf', 'docx', 'xlsx', 'csv'].includes(format)) return send(res, 400, { error: 'Unknown format' })
      const out = await renderExport(m[1], format)
      send(res, 200, out.data, out.mime)
    },
  },
  { method: 'POST', pattern: /^\/api\/v1\/sessions\/([\w-]+)\/replay$/, handle: async (m, req, res) => send(res, 200, await runs().replay(m[1], (await readBody(req)) as { attempts?: number })) },
  { method: 'GET', pattern: /^\/api\/v1\/defects$/, handle: (_m, _q, res) => send(res, 200, db.defects.list()) },
  { method: 'GET', pattern: /^\/api\/v1\/runs$/, handle: (_m, _q, res) => send(res, 200, db.runs.list(100)) },
  {
    method: 'GET',
    pattern: /^\/api\/v1\/runs\/([\w-]+)$/,
    handle: (m, _q, res) => {
      const r = db.runs.get(m[1])
      return r ? send(res, 200, r) : send(res, 404, { error: 'Run not found' })
    },
  },
  { method: 'GET', pattern: /^\/api\/v1\/suites$/, handle: (_m, _q, res) => send(res, 200, db.suites.list()) },
  { method: 'POST', pattern: /^\/api\/v1\/suites\/([\w-]+)\/run$/, handle: async (m, _q, res) => send(res, 200, await runs().runSuite(m[1])) },
  {
    method: 'POST',
    pattern: /^\/api\/v1\/search$/,
    handle: async (_m, req, res) => {
      const { query } = (await readBody(req)) as { query?: string }
      send(res, 200, await searchSessions(String(query ?? '')))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/v1\/events$/,
    handle: (_m, req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      const fn = (name: string, payload: unknown) => res.write(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`)
      bus.on('*', fn)
      const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
      req.on('close', () => {
        bus.off('*', fn)
        clearInterval(ping)
      })
    },
  },
]

export async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (!authorized(req)) return send(res, 401, { error: 'Missing or wrong bearer token' })
  for (const r of routes) {
    if (r.method !== req.method) continue
    const m = url.pathname.match(r.pattern)
    if (!m) continue
    try {
      await r.handle(m, req, res, url)
    } catch (err) {
      if (!res.headersSent) send(res, 500, { error: (err as Error).message })
    }
    return
  }
  send(res, 404, { error: 'Not found' })
}

/** Local REST API on 127.0.0.1 only. */
export function startApiServer(): Promise<number | null> {
  stopApiServer()
  const s = getSettings().api
  if (!s.enabled) return Promise.resolve(null)
  return new Promise((resolve) => {
    server = createServer((req, res) => void handle(req, res))
    server.on('error', (err) => {
      console.warn(`Local API could not start: ${err.message}`)
      resolve(null)
    })
    server.listen(s.port, '127.0.0.1', () => resolve(s.port))
  })
}

export function stopApiServer() {
  server?.close()
  server = null
}
