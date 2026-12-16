import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { API_METHODS, type DashboardData, type DeepPartial, type ExportFormat, type HomeStats, type StartSessionInput } from '@shared/api'
import { DEFAULT_PROMPTS, DEFAULT_SETTINGS } from '@shared/defaults'
import { isReadOnly } from '@shared/editions'
import { sessionContext } from '@shared/defect'
import { parseCommands } from '@shared/voice'
import { integration } from '@shared/integrations'
import type { AiTask, Defect, DocsKind, ID, IntegrationId, NoteTag, Project, ProviderConfig, RepoKind, Role, ScriptFramework, Settings, Step, Suite, TestMgmtKind, TrackerKind } from '@shared/types'
import { adapterFor, gateway, listModels, monthCost, monthStart } from './ai'
import { apiToken, rotateApiToken } from './api-server'
import * as artifacts from './artifacts'
import { auditCsv, record } from './audit'
import * as db from './db'
import { diagnosticsBundle } from './diagnostics'
import { bus } from './events'
import { integrationAccount } from './integrations/base'
import { testIntegration } from './integrations/test'
import { tracker } from './integrations/trackers'
import type { JiraConnector } from './integrations/trackers/jira'
import * as license from './license'
import { deleteSessionMedia, storeMedia } from './media'
import { exporters, listPlugins, pluginsDir, runExporter, setPluginEnabled } from './plugins'
import { getPolicy } from './policy'
import { downloadSpeechModel, removeSpeechModel, speechStatus } from './speech'
import type { RecorderEngine } from './recorder/core'
import { canDo, isProBuild, pro, proOnly, requirePermission, type Handler } from './pro'
import { getSecret, providerAccount, removeSecret, setSecret } from './secrets'
import { deepMerge, exportableSettings, getSettings, replaceSettings, updateSettings } from './settings'
import * as share from './share'
import { checkForUpdates, installOfflinePackage, installUpdate, pendingReleaseNotes, updateStatus } from './updater'
import { deliver } from './webhooks'
import { broadcast, closeRecorderBar, isAppUrl, openRecorderBar, setBarExpanded, showMainWindow } from './windows'

/** IPC is only for Tracewise's own pages, never for a recorded site or any other frame. */
export function fromApp(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return isAppUrl(e.senderFrame?.url ?? '')
}

function guardWritable() {
  if (isReadOnly(license.licenseInfo())) throw new Error('Tracewise is in read-only mode because the license could not be validated for 7 days. Connect to the internet, then try again.')
}

function stats(): HomeStats {
  const sessions = db.sessions.list()
  const defects = db.defects.list()
  const ended = sessions.filter((s) => s.status === 'ended')
  const passed = ended.filter((s) => (s.failureCount ?? 0) === 0).length
  return {
    sessions: sessions.length,
    steps: db.steps.count(),
    failures: sessions.reduce((n, s) => n + (s.failureCount ?? 0), 0),
    defectsOpen: defects.filter((d) => d.status === 'draft').length,
    defectsFiled: defects.filter((d) => d.status === 'filed').length,
    passRate: ended.length ? passed / ended.length : null,
    aiCostMonth: monthCost(),
  }
}

function dashboard(): DashboardData {
  const sessions = db.sessions.list().filter((s) => s.status === 'ended').reverse()
  const defects = db.defects.list()
  const rows = sessions.map((s) => {
    const steps = db.steps.bySession(s.id).filter((x) => !['note', 'screenshot', 'voice'].includes(x.action))
    const failed = steps.filter((x) => x.status === 'failed').length
    return { id: s.id, title: s.title, at: s.startedAt, passed: steps.length - failed, failed, tester: s.tester ?? 'Unknown', storyKey: s.storyKey, environment: s.environment, defects: defects.filter((d) => d.sessionId === s.id).length, summary: s.storySummary }
  })
  const stories = new Map<string, DashboardData['stories'][number]>()
  for (const r of rows) {
    if (!r.storyKey) continue
    const st = stories.get(r.storyKey) ?? { key: r.storyKey, summary: r.summary, sessions: 0, passed: 0, failed: 0, defects: 0, lastAt: 0 }
    st.sessions++
    if (r.failed) st.failed++
    else st.passed++
    st.defects += r.defects
    st.lastAt = Math.max(st.lastAt, r.at)
    stories.set(r.storyKey, st)
  }
  const testers = new Map<string, DashboardData['testers'][number]>()
  for (const r of rows) {
    const t = testers.get(r.tester) ?? { name: r.tester, sessions: 0, steps: 0, defects: 0, failures: 0 }
    t.sessions++
    t.steps += r.passed + r.failed
    t.defects += r.defects
    t.failures += r.failed
    testers.set(r.tester, t)
  }
  const severity: Record<string, number> = { blocker: 0, critical: 0, major: 0, minor: 0, trivial: 0 }
  for (const d of defects) severity[d.severity]++
  return {
    sessions: rows.map(({ summary: _s, ...r }) => r),
    stories: [...stories.values()].sort((a, b) => b.lastAt - a.lastAt),
    testers: [...testers.values()].sort((a, b) => b.sessions - a.sessions),
    severity,
    runs: db.runs.list(100).map((r) => ({ at: r.startedAt, status: r.status })),
  }
}

async function saveWithDialog(defaultPath: string, data: Buffer | string): Promise<string | null> {
  const { filePath, canceled } = await dialog.showSaveDialog({ defaultPath })
  if (canceled || !filePath) return null
  writeFileSync(filePath, data)
  return filePath
}

export function registerIpc(engine: RecorderEngine, hotkeys: { register(): void; unregister(): void }) {
  const handlers: Record<string, Record<string, Handler>> = {
    app: {
      info: () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, ffmpeg: pro.video?.available() ?? false, build: isProBuild ? ('pro' as const) : ('community' as const), pluginsDir: pluginsDir(), apiPort: getSettings().api.enabled ? getSettings().api.port : null }),
      openExternal: (url: string) => {
        if (/^https?:\/\//.test(url) || url.startsWith('mailto:')) return shell.openExternal(url)
      },
      /** Folders only (the plugins folder, an exported test project): never a file the OS would run. */
      openPath: (p: string) => {
        if (typeof p !== 'string' || !existsSync(p) || !statSync(p).isDirectory()) throw new Error('Only folders can be opened.')
        return shell.openPath(p)
      },
      showWindow: () => showMainWindow(),
      installVideoSupport: () => (pro.video ? pro.video.install() : proOnly('Video recording')()),
      diagnostics: () => diagnosticsBundle(),
      releaseNotes: () => pendingReleaseNotes(),
      /** Feedback opens a prefilled GitHub issue; the diagnostics bundle is saved for the user to attach. */
      feedback: async (message: string, includeDiagnostics: boolean) => {
        let note = ''
        if (includeDiagnostics) {
          const file = join(app.getPath('downloads'), `tracewise-diagnostics-${Date.now()}.json`)
          writeFileSync(file, diagnosticsBundle())
          note = `\n\n_Diagnostics saved to ${file.split(/[\\/]/).pop()}; drag it into this issue._`
          shell.showItemInFolder(file)
        }
        const url = `https://github.com/abdul712/tracewise/issues/new?title=${encodeURIComponent(message.split('\n')[0].slice(0, 80))}&body=${encodeURIComponent(`${message}\n\nVersion: ${app.getVersion()} (${process.platform})${note}`)}`
        await shell.openExternal(url)
        return url
      },
    },
    settings: {
      get: () => getSettings(),
      update: (patch: DeepPartial<Settings>) => updateSettings(patch),
      policy: () => getPolicy(),
      export: async () => {
        const p = await saveWithDialog('tracewise-settings.json', exportableSettings())
        if (p) record('settings.export', p)
        return p
      },
      import: async () => {
        const { filePaths, canceled } = await dialog.showOpenDialog({ filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] })
        if (canceled || !filePaths[0]) return null
        const incoming = JSON.parse(readFileSync(filePaths[0], 'utf8')) as Partial<Settings>
        const merged = deepMerge(structuredClone(DEFAULT_SETTINGS), { ...incoming, onboarded: true })
        record('settings.import', filePaths[0])
        return replaceSettings(merged)
      },
    },
    license: {
      info: () => license.licenseInfo(),
      activate: async (key: string) => {
        const info = await license.activate(key)
        broadcast('license:changed', info)
        record('license.activate', info.email ?? '', info.edition)
        return info
      },
      deactivate: async () => {
        const info = await license.deactivate()
        broadcast('license:changed', info)
        record('license.deactivate', info.machineId)
        return info
      },
      startTrial: () => {
        const info = license.startTrial()
        broadcast('license:changed', info)
        return info
      },
      refresh: async () => {
        const info = await license.validateOnline()
        broadcast('license:changed', info)
        return info
      },
    },
    projects: {
      list: () => db.projects.list(),
      save: (p: Project) => {
        requirePermission('manageProjects')
        const project = { ...p, id: p.id || randomUUID(), createdAt: p.createdAt || Date.now() }
        db.projects.save(project)
        return project
      },
      remove: (id: ID) => {
        requirePermission('manageProjects')
        db.projects.remove(id)
      },
    },
    sessions: {
      list: () => db.sessions.list(),
      get: (id: ID) => {
        const session = db.sessions.get(id)
        if (!session) return null
        return { session, steps: db.steps.bySession(id), events: db.events.bySession(id), defects: db.defects.bySession(id), media: db.media.bySession(id), runs: db.runs.bySession(id) }
      },
      remove: (id: ID) => {
        if (engine.state().sessionId === id) throw new Error('Stop the recording before deleting this session.')
        const s = db.sessions.get(id)
        db.sessions.remove(id)
        deleteSessionMedia(id)
        record('session.delete', s?.title ?? id)
      },
      rename: (id: ID, title: string) => {
        const s = db.sessions.get(id)
        if (s) db.sessions.save({ ...s, title })
      },
      updateStep: (step: Step) => db.steps.save(step),
      deleteStep: (id: ID) => db.steps.remove(id),
      defects: () => db.defects.list(),
      stats: () => stats(),
      dashboard: () => {
        license.requireFeature('dashboards')
        return dashboard()
      },
      search: (q: string) => artifacts.searchSessions(q),
      addComment: proOnly('Debrief comments'),
    },
    recorder: {
      start: async (input: StartSessionInput) => {
        guardWritable()
        const s = getSettings()
        const mode = input.mode ?? s.capture.mode
        if (mode === 'screen') license.requireFeature('screenMode')
        const project = input.projectId ? (db.projects.list().find((p) => p.id === input.projectId) ?? null) : null
        const session = await engine.start({ ...input, mode }, s, project, {
          video: s.capture.video && license.can('video') && (pro.video?.available() ?? false),
          instantReplay: license.can('instantReplay') && (pro.video?.available() ?? false),
          tester: s.team.user?.name || s.profile.name,
          transcribe: license.can('voiceNotes') ? (audio, mime, sessionId) => gateway.transcribe(audio, mime, { sessionId }) : undefined,
        })
        openRecorderBar(s.recorderLayout)
        hotkeys.register()
        bus.emitEvent('session.started', session)
        return session
      },
      stop: () => engine.stop(),
      pause: () => engine.pause(),
      resume: () => engine.resume(),
      note: async (text: string, tag: NoteTag) => {
        setBarExpanded(false)
        await engine.note(text, tag)
      },
      markFail: async (text: string) => {
        setBarExpanded(false)
        await engine.markFail(text)
      },
      screenshot: () => engine.screenshot(),
      toggleAssert: () => engine.toggleAssert(),
      assertUrl: () => engine.assertUrl(),
      state: () => engine.state(),
      focusBar: () => setBarExpanded(false),
      voice: (audio: ArrayBuffer, mime: string, transcript?: string) => {
        license.requireFeature('voiceNotes')
        return engine.voiceNote(Buffer.from(audio), mime, transcript)
      },
      /** Voice commands are free. Requests the grammar cannot read go to the Pro voice agent when it is on. */
      command: async (text: string) => {
        guardWritable()
        const { commands, unknown } = parseCommands(text)
        const voice = getSettings().voice
        if ((unknown.length || !commands.length) && voice.agent && pro.voice && license.can('voiceAgent')) return pro.voice.agent(text, { engine, broadcast })
        return engine.command(text)
      },
      setListening: (on: boolean) => engine.setListening(on),
      saveReplay: () => {
        license.requireFeature('instantReplay')
        return engine.saveInstantReplay()
      },
    },
    speech: {
      models: () => speechStatus(),
      download: (id: string) => downloadSpeechModel(id, (p) => broadcast('speech:progress', p)),
      remove: (id: string) => removeSpeechModel(id),
      transcribe: (audio: ArrayBuffer, mime: string) => gateway.transcribe(Buffer.from(audio), mime, { sessionId: engine.currentSession?.id }),
    },
    voice: {
      realtimeStart: proOnly('Realtime voice'),
      realtimeAudio: proOnly('Realtime voice'),
      realtimeStop: () => undefined,
      testRealtime: proOnly('Realtime voice'),
    },
    media: {
      saveAnnotated: (sessionId: ID, stepId: ID | undefined, pngBase64: string) => storeMedia(sessionId, 'annotated', 'image/png', Buffer.from(pngBase64, 'base64'), stepId),
      save: (id: ID) => share.saveMedia(id),
    },
    ai: {
      listModels: async (providerId: ID) => {
        const p = getSettings().ai.providers.find((x) => x.id === providerId)
        if (!p) throw new Error('Provider not found.')
        return listModels(p)
      },
      testProvider: async (providerId: ID) => {
        const p = getSettings().ai.providers.find((x) => x.id === providerId)
        if (!p) return { ok: false, message: 'Provider not found.' }
        try {
          const models = await adapterFor(p).listModels()
          return { ok: true, message: `Connected · ${models.length} models available` }
        } catch (err) {
          return { ok: false, message: (err as Error).message }
        }
      },
      addProvider: (input: Omit<ProviderConfig, 'id' | 'hasKey' | 'favorites'>, apiKey?: string) => {
        requirePermission('manageKeys')
        const allowed = getPolicy()?.allowedProviders
        if (allowed && !allowed.includes(input.kind)) throw new Error('Your administrator does not allow this AI provider.')
        const provider: ProviderConfig = { ...input, id: randomUUID(), hasKey: false, favorites: [] }
        if (apiKey) setSecret(providerAccount(provider.id), apiKey.trim())
        updateSettings({ ai: { providers: [...getSettings().ai.providers, provider] } })
        record('ai.provider.add', input.label)
        return getSettings().ai.providers.find((p) => p.id === provider.id)!
      },
      removeProvider: (id: ID) => {
        requirePermission('manageKeys')
        removeSecret(providerAccount(id))
        const s = getSettings()
        const strip = (r: Settings['ai']['routes'][AiTask]) => ({ ...r, primary: r.primary?.providerId === id ? null : r.primary, fallbacks: r.fallbacks.filter((f) => f.providerId !== id) })
        const routes = Object.fromEntries(Object.entries(s.ai.routes).map(([k, r]) => [k, strip(r)])) as Settings['ai']['routes']
        updateSettings({ ai: { providers: s.ai.providers.filter((p) => p.id !== id), routes } })
      },
      usage: () => db.usage.list(monthStart(new Date(Date.now() - 1000 * 60 * 60 * 24 * 90))),
      defaultPrompt: (task: AiTask) => DEFAULT_PROMPTS[task],
      previewPrompt: async (task: AiTask, system: string, sessionId: ID) => {
        const { session, steps, events } = artifacts.load(sessionId)
        const res = await gateway.run(task, [{ type: 'text', text: sessionContext(session, steps, events) }], { system, sessionId })
        return res.text
      },
      cleanSteps: (sessionId: ID) => artifacts.cleanSteps(sessionId),
      analyzeScreenshot: (stepId: ID) => artifacts.analyzeScreenshot(stepId),
    },
    artifacts: {
      draftDefect: (sessionId: ID, stepId: ID | null) => artifacts.draftDefect(sessionId, stepId),
      saveDefect: (d: Defect) => artifacts.saveDefect(d),
      deleteDefect: (id: ID) => db.defects.remove(id),
      duplicates: (title: string, kind: TrackerKind, fields: { projectKey?: string; target?: string }) => artifacts.findDuplicates(title, kind, fields),
      testCases: (sessionId: ID, useAi: boolean) => artifacts.testCases(sessionId, useAi),
      script: (sessionId: ID, useAi: boolean, fw?: ScriptFramework) => artifacts.script(sessionId, useAi, fw),
      saveScript: (sessionId: ID, code: string) => artifacts.saveScript(sessionId, code),
      exportProject: (sessionId: ID, fw?: ScriptFramework) => artifacts.exportProject(sessionId, fw),
      exportReport: (sessionId: ID, format: ExportFormat, language?: string) => share.exportReport(sessionId, format, language),
      exporters: () => [...exporters.entries()].map(([key, e]) => ({ key, name: e.name, extension: e.extension })),
      exportPlugin: async (sessionId: ID, key: string) => {
        const out = await runExporter(key, sessionId)
        const p = await saveWithDialog(`${db.sessions.get(sessionId)?.title ?? 'session'}.${out.ext}`, out.data)
        if (p) {
          record('report.export', p, key)
          bus.emitEvent('export.created', { sessionId, format: key, path: p })
        }
        return p
      },
      exportMedia: (sessionId: ID, kind: 'har' | 'trace' | 'video') => share.exportMedia(sessionId, kind),
      email: proOnly('Email reports'),
      publish: proOnly('Publishing to Confluence, Notion and SharePoint'),
      pushTestManagement: proOnly('Test management integrations'),
      testManagementProjects: proOnly('Test management integrations'),
      pullRequest: proOnly('Pull requests'),
      repos: proOnly('Pull requests'),
      triggerCi: proOnly('Jenkins triggers'),
      summarize: (sessionId: ID) => artifacts.summarize(sessionId),
    },
    integrations: {
      save: (id: IntegrationId, values: Record<string, string>, enabled: boolean, secret?: string) => {
        requirePermission('manageKeys')
        if (secret) setSecret(integrationAccount(id), secret.trim())
        const all = { ...getSettings().integrations, [id]: { enabled, values, hasSecret: false } }
        updateSettings({ integrations: all })
        record('integration.save', integration(id).name)
      },
      remove: (id: IntegrationId) => {
        requirePermission('manageKeys')
        removeSecret(integrationAccount(id))
        const all = { ...getSettings().integrations }
        delete all[id]
        updateSettings({ integrations: all })
      },
      test: (id: IntegrationId) => testIntegration(id),
    },
    trackers: {
      meta: (kind: TrackerKind, projectKey?: string) => tracker(kind).meta(projectKey),
      file: (defectId: ID, kind: TrackerKind, fields: Parameters<typeof artifacts.fileDefect>[2]) => {
        guardWritable()
        requirePermission('fileDefects')
        return artifacts.fileDefect(defectId, kind, fields)
      },
      findStories: (q: string) => (tracker('jira') as JiraConnector).findIssues(q),
      sync: proOnly('Two-way tracker sync'),
      transitions: (defectId: ID) => {
        const d = db.defects.get(defectId)
        if (!d?.tracker || !d.trackerKey) return []
        return tracker(d.tracker).transitions(d.trackerKey)
      },
      transition: proOnly('Two-way tracker sync'),
    },
    runs: {
      replay: proOnly('Replay verification'),
      list: (sessionId?: ID) => (sessionId ? db.runs.bySession(sessionId) : db.runs.list()),
      get: (id: ID) => db.runs.get(id),
      acceptHealing: proOnly('Self-healing locators'),
      secrets: () => [],
      setSecret: proOnly('Replay verification'),
      verify: proOnly('Fix verification'),
    },
    suites: {
      list: () => db.suites.list(),
      save: proOnly('Regression suites'),
      remove: (id: ID) => db.suites.remove(id),
      run: proOnly('Regression suites'),
    },
    platform: {
      plugins: () => listPlugins(),
      setPluginEnabled: (id: string, enabled: boolean) => setPluginEnabled(id, enabled),
      apiToken: () => apiToken(),
      rotateApiToken: () => rotateApiToken(),
      webhookSecret: (id: ID, secret: string | null) => (secret ? setSecret(`webhook:${id}`, secret) : removeSecret(`webhook:${id}`)),
      testWebhook: (id: ID) => {
        const w = getSettings().webhooks.find((x) => x.id === id)
        if (!w) throw new Error('Webhook not found.')
        return deliver(w.url, 'ping', { message: 'Hello from Tracewise' }, w.hasSecret ? getSecret(`webhook:${id}`) : null)
      },
      audit: (sinceDays?: number) => {
        license.requireFeature('audit')
        return db.audit.list(sinceDays ? Date.now() - sinceDays * 86_400_000 : 0)
      },
      exportAudit: async () => {
        license.requireFeature('audit')
        const p = await saveWithDialog('tracewise-audit.csv', auditCsv())
        if (p) record('audit.export', p)
        return p
      },
      cliInfo: () => {
        const exe = process.execPath
        const command = process.platform === 'win32' ? `"${exe}" --cli` : `"${exe}" --cli`
        const mcpConfig = JSON.stringify({ mcpServers: { tracewise: { command: exe, args: app.isPackaged ? ['--mcp'] : [app.getAppPath(), '--mcp'] } } }, null, 2)
        return { command: app.isPackaged ? command : `${command.replace(' --cli', '')} "${app.getAppPath()}" --cli`, mcpConfig }
      },
      installOfflineUpdate: () => installOfflinePackage(),
    },
    team: {
      ...Object.fromEntries(['signIn', 'register', 'signInSso', 'signOut', 'members', 'invite', 'setRole', 'pull', 'push', 'share', 'syncComments'].map((m) => [m, proOnly('Team workspaces')])),
      guestReports: () => [],
      triage: proOnly('The guest reporting portal'),
      permissions: () => ({ fileDefects: canDo('fileDefects'), editTemplates: canDo('editTemplates'), manageKeys: canDo('manageKeys'), manageProjects: canDo('manageProjects') }),
    },
    updates: {
      status: () => updateStatus(),
      check: () => checkForUpdates(),
      install: () => installUpdate(),
    },
  }

  // The Pro build replaces the Community fallbacks above with real implementations.
  for (const [ns, methods] of Object.entries(pro.handlers ?? {})) handlers[ns] = { ...handlers[ns], ...methods }

  for (const [ns, methods] of Object.entries(API_METHODS)) {
    for (const method of methods) {
      const fn = handlers[ns]?.[method]
      if (!fn) throw new Error(`Missing IPC handler ${ns}:${method}`)
      ipcMain.handle(`${ns}:${method}`, async (e, ...args: unknown[]) => {
        if (!fromApp(e)) throw new Error('Blocked: IPC from outside Tracewise.')
        return (fn as (...a: unknown[]) => unknown)(...args)
      })
    }
  }

  ipcMain.on('recorder:expand', (e, expanded: boolean) => {
    if (fromApp(e)) setBarExpanded(Boolean(expanded))
  })

  engine.on('ended', (session) => {
    hotkeys.unregister()
    closeRecorderBar()
    showMainWindow(`/session/${session.id}`)
    bus.emitEvent('session.ended', session)
    record('session.record', session.title, `${session.stepCount ?? 0} steps`)
    // AI step clean-up and summary run in the background after the session ends.
    const s = getSettings()
    void (async () => {
      if (s.ai.cleanSteps && gateway.hasModel('steps')) await artifacts.cleanSteps(session.id).catch(() => undefined)
      if (gateway.hasModel('summary')) await artifacts.summarize(session.id).catch(() => undefined)
      broadcast('nav', `/session/${session.id}?refresh=${Date.now()}`)
    })()
  })
  engine.on('timebox', (session) => {
    broadcast('recorder:timebox', session)
  })
}
