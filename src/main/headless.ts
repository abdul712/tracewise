import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { app } from 'electron'
import { z } from 'zod'
import { generateScript } from '@shared/codegen'
import type { Defect, Run, ScriptFramework, Session, Suite } from '@shared/types'
import { getSecret } from './secrets'
import { getSettings } from './settings'

/**
 * Data access for the CLI and the MCP server. When the desktop app is running, calls go
 * through its local REST API (so the open database is never written twice); otherwise
 * Tracewise runs in-process without a window.
 */
interface Backend {
  sessions(): Promise<Session[]>
  session(id: string): Promise<unknown>
  defects(): Promise<Defect[]>
  suites(): Promise<Suite[]>
  script(id: string, framework?: ScriptFramework): Promise<{ main: { path: string; content: string }; files: { path: string; content: string }[]; envVars: string[] }>
  report(id: string, format: string): Promise<Buffer>
  replay(id: string, attempts?: number): Promise<Run>
  runSuite(id: string): Promise<Run>
  search(q: string): Promise<{ answer: string; sessionIds: string[] }>
}

function httpBackend(port: number, token: string): Backend {
  const base = `http://127.0.0.1:${port}/api/v1`
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } })
    if (!res.ok) throw new Error(`Tracewise API ${res.status}: ${await res.text()}`)
    return res
  }
  return {
    sessions: async () => (await call('/sessions')).json(),
    session: async (id) => (await call(`/sessions/${id}`)).json(),
    defects: async () => (await call('/defects')).json(),
    suites: async () => (await call('/suites')).json(),
    script: async (id, fw) => (await call(`/sessions/${id}/script?project=1${fw ? `&framework=${fw}` : ''}`)).json(),
    report: async (id, format) => Buffer.from(await (await call(`/sessions/${id}/report?format=${format}`)).arrayBuffer()),
    replay: async (id, attempts) => (await call(`/sessions/${id}/replay`, { method: 'POST', body: JSON.stringify({ attempts }) })).json(),
    runSuite: async (id) => (await call(`/suites/${id}/run`, { method: 'POST' })).json(),
    search: async (q) => (await call('/search', { method: 'POST', body: JSON.stringify({ query: q }) })).json(),
  }
}

async function localBackend(): Promise<Backend> {
  const db = await import('./db')
  await db.openDb()
  const { pro, ProOnlyError } = await import('./pro')
  const runs = () => {
    if (!pro.runs) throw new ProOnlyError('Replay and regression suites')
    return pro.runs
  }
  const { renderExport } = await import('./exports')
  const { searchSessions } = await import('./artifacts')
  const save = <T>(v: T) => {
    db.flushDb()
    return v
  }
  return {
    sessions: async () => db.sessions.list(),
    session: async (id) => ({ session: db.sessions.get(id), steps: db.steps.bySession(id), defects: db.defects.bySession(id), events: db.events.bySession(id) }),
    defects: async () => db.defects.list(),
    suites: async () => db.suites.list(),
    script: async (id, fw) => {
      const s = db.sessions.get(id)
      if (!s) throw new Error('Session not found')
      const out = generateScript(s, db.steps.bySession(id), { ...getSettings().script, framework: fw ?? getSettings().script.framework })
      return { main: out.main, files: out.project, envVars: out.envVars }
    },
    report: async (id, format) => (await renderExport(id, format as 'pdf')).data,
    replay: async (id, attempts) => save(await runs().replay(id, { attempts })),
    runSuite: async (id) => save(await runs().runSuite(id)),
    search: async (q) => searchSessions(q),
  }
}

async function backend(otherInstanceRunning: boolean): Promise<Backend> {
  if (otherInstanceRunning) {
    const s = getSettings().api
    // CI runners often have no keychain: the token can come from the environment instead.
    let token = process.env.TRACEWISE_API_TOKEN ?? null
    if (!token) {
      try {
        token = getSecret('api:token')
      } catch {
        token = null
      }
    }
    if (!s.enabled || !token) throw new Error('Tracewise is open. Turn on the local API in Settings → API, CLI & plugins (or set TRACEWISE_API_TOKEN), or quit Tracewise, then run the command again.')
    return httpBackend(s.port, token)
  }
  return localBackend()
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}

const HELP = `Tracewise CLI

Usage: tracewise <command> [options]

Commands:
  sessions                         List sessions (newest first)
  show <session>                   Print a session with steps and defects (JSON)
  replay <session> [--attempts N]  Replay a session; exit code 1 if it fails
  suite <suite-id|name>            Run a regression suite; exit code 1 if it fails
  suites                           List suites
  export <session> --format pdf|html|docx|xlsx|csv --out <file>
  project <session> --out <dir> [--framework playwright-ts|playwright-js|cypress|selenium-java|selenium-python|selenium-csharp]
  defects                          List defects
  search "<question>"              Ask across all sessions
  mcp                              Run the MCP server on stdio

Options:
  --json                           Machine-readable output
`

async function cli(argv: string[], other: boolean): Promise<number> {
  const [cmd, target] = argv
  const json = argv.includes('--json')
  const out = (v: unknown, text: () => string) => process.stdout.write(`${json ? JSON.stringify(v, null, 2) : text()}\n`)
  if (!cmd || cmd === 'help' || cmd === '--help') {
    process.stdout.write(HELP)
    return 0
  }
  const b = await backend(other)
  switch (cmd) {
    case 'sessions': {
      const list = await b.sessions()
      out(list, () => list.map((s) => `${s.id}  ${new Date(s.startedAt).toISOString().slice(0, 16)}  ${(s.failureCount ?? 0) > 0 ? 'FAIL' : 'PASS'}  ${s.title}`).join('\n'))
      return 0
    }
    case 'show': {
      const v = await b.session(target)
      out(v, () => JSON.stringify(v, null, 2))
      return 0
    }
    case 'replay': {
      const run = await b.replay(target, Number(arg(argv, 'attempts')) || undefined)
      out(run, () => [`Replay ${run.status.toUpperCase()} (${run.attempts} attempt${run.attempts === 1 ? '' : 's'})`, ...run.results.filter((r) => r.status !== 'passed').map((r) => `  ${r.status} #${r.index + 1} ${r.description}${r.error ? `: ${r.error}` : ''}`), run.error ?? ''].filter(Boolean).join('\n'))
      return run.status === 'passed' ? 0 : 1
    }
    case 'suites': {
      const list = await b.suites()
      out(list, () => list.map((s) => `${s.id}  ${s.sessionIds.length} sessions  ${s.lastRun?.status ?? 'never run'}  ${s.name}`).join('\n'))
      return 0
    }
    case 'suite': {
      const suites = await b.suites()
      const suite = suites.find((s) => s.id === target || s.name === target)
      if (!suite) throw new Error(`No suite "${target}"`)
      const run = await b.runSuite(suite.id)
      out(run, () => `Suite "${suite.name}" ${run.status.toUpperCase()} · ${run.children?.length ?? 0} sessions`)
      return run.status === 'passed' ? 0 : 1
    }
    case 'export': {
      const format = arg(argv, 'format') ?? 'pdf'
      const file = resolve(arg(argv, 'out') ?? `${target}.${format}`)
      writeFileSync(file, await b.report(target, format))
      out({ file }, () => `Wrote ${file}`)
      return 0
    }
    case 'project': {
      const dir = resolve(arg(argv, 'out') ?? `tracewise-${target}`)
      const res = await b.script(target, arg(argv, 'framework') as ScriptFramework | undefined)
      for (const f of res.files) {
        mkdirSync(dirname(join(dir, f.path)), { recursive: true })
        writeFileSync(join(dir, f.path), f.content)
      }
      out({ dir, files: res.files.length, envVars: res.envVars }, () => `Wrote ${res.files.length} files to ${dir}${res.envVars.length ? `\nSet: ${res.envVars.join(', ')}` : ''}`)
      return 0
    }
    case 'defects': {
      const list = await b.defects()
      out(list, () => list.map((d) => `${d.trackerKey ?? 'draft'}  ${d.severity}  ${d.title}`).join('\n'))
      return 0
    }
    case 'search': {
      const r = await b.search(argv.slice(1).filter((a) => !a.startsWith('--')).join(' '))
      out(r, () => `${r.answer}\n${r.sessionIds.map((id) => `  ${id}`).join('\n')}`)
      return 0
    }
    default:
      process.stderr.write(`Unknown command "${cmd}".\n\n${HELP}`)
      return 2
  }
}

async function mcp(other: boolean) {
  const trace = (m: string) => process.env.TRACEWISE_DEBUG && process.stderr.write(`[mcp] ${m}\n`)
  trace('importing sdk')
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')
  trace('sdk loaded')
  const b = await backend(other)
  trace('backend ready')
  const server = new McpServer({ name: 'tracewise', version: app.getVersion() })
  const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] })

  server.registerTool('list_sessions', { description: 'List recorded test sessions, newest first, with pass/fail counts.', inputSchema: { limit: z.number().int().min(1).max(200).optional() } }, async ({ limit }) =>
    text((await b.sessions()).slice(0, limit ?? 50).map((s) => ({ id: s.id, title: s.title, startedAt: new Date(s.startedAt).toISOString(), steps: s.stepCount, failures: s.failureCount, environment: s.environment, build: s.build }))),
  )
  server.registerTool('get_session', { description: 'Get one session: steps (with status and flags), console/network failures and defects.', inputSchema: { id: z.string() } }, async ({ id }) => text(await b.session(id)))
  server.registerTool('list_defects', { description: 'List defects with severity, tracker key and status.', inputSchema: {} }, async () =>
    text((await b.defects()).map((d) => ({ id: d.id, sessionId: d.sessionId, title: d.title, severity: d.severity, trackerKey: d.trackerKey, trackerUrl: d.trackerUrl, status: d.trackerStatus ?? d.status, verification: d.verification?.status }))),
  )
  server.registerTool(
    'get_script',
    { description: 'Generate the automated test for a session (Playwright by default, or Cypress/Selenium).', inputSchema: { id: z.string(), framework: z.enum(['playwright-ts', 'playwright-js', 'cypress', 'selenium-java', 'selenium-python', 'selenium-csharp']).optional() } },
    async ({ id, framework }) => {
      const r = await b.script(id, framework)
      return text(`// ${r.main.path}\n${r.main.content}${r.envVars.length ? `\n// Env vars: ${r.envVars.join(', ')}` : ''}`)
    },
  )
  server.registerTool('search_sessions', { description: 'Answer a question across all sessions (e.g. "which sessions hit a 500 on checkout?").', inputSchema: { question: z.string() } }, async ({ question }) => text(await b.search(question)))
  server.registerTool('replay_session', { description: 'Replay a session in a headless browser and report pass, fail or flaky.', inputSchema: { id: z.string(), attempts: z.number().int().min(1).max(5).optional() } }, async ({ id, attempts }) => {
    const r = await b.replay(id, attempts)
    return text({ status: r.status, flakySteps: r.flakySteps, failures: r.results.filter((x) => x.status === 'failed').map((x) => ({ step: x.index + 1, description: x.description, error: x.error })), healed: r.healed.length, error: r.error })
  })
  server.registerTool('list_suites', { description: 'List regression suites and their last result.', inputSchema: {} }, async () => text(await b.suites()))
  server.registerTool('run_suite', { description: 'Run a regression suite.', inputSchema: { id: z.string() } }, async ({ id }) => {
    const r = await b.runSuite(id)
    return text({ status: r.status, sessions: r.children?.length ?? 0 })
  })
  server.registerTool('get_report', { description: 'Get a session execution report as HTML.', inputSchema: { id: z.string() } }, async ({ id }) => text((await b.report(id, 'html')).toString('utf8')))

  await server.connect(new StdioServerTransport())
  process.stderr.write('tracewise MCP server ready\n')
}

/** Entry for `--cli ...` and `--mcp`. Returns the process exit code. */
export async function runHeadless(argv: string[], otherInstanceRunning: boolean): Promise<number> {
  const i = argv.findIndex((a) => a === '--cli' || a === '--mcp')
  const rest = argv.slice(i + 1)
  try {
    if (argv[i] === '--mcp' || rest[0] === 'mcp') {
      await mcp(otherInstanceRunning)
      return -1 // keep running until stdin closes
    }
    return await cli(rest, otherInstanceRunning)
  } catch (err) {
    process.stderr.write(`tracewise: ${(err as Error).message}\n`)
    return 1
  }
}
