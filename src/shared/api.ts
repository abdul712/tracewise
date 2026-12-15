import type { SpeechModelStatus } from './speech'
import type { CommandResult } from './voice'
import type {
  AiTask,
  AuditEntry,
  CaptureEvent,
  CaptureMode,
  Defect,
  DefectDraft,
  DocsKind,
  DuplicateCandidate,
  FileResult,
  ID,
  IntegrationId,
  LicenseInfo,
  MediaItem,
  ModelInfo,
  NoteTag,
  Policy,
  Project,
  ProviderConfig,
  RecorderState,
  RepoKind,
  Role,
  Run,
  ScriptFramework,
  Session,
  SessionType,
  Settings,
  Step,
  StepComment,
  Suite,
  TestCase,
  TestMgmtKind,
  TrackerKind,
  UsageRecord,
} from './types'

export interface StartSessionInput {
  projectId: ID | null
  title: string
  type: SessionType
  mode?: CaptureMode
  charter?: string
  timeboxMin?: number
  storyKey?: string
  storyUrl?: string
  storySummary?: string
  environment?: string
  build?: string
  metadata?: Record<string, string>
  startUrl: string
}

export interface SessionBundle {
  session: Session
  steps: Step[]
  events: CaptureEvent[]
  defects: Defect[]
  media: MediaItem[]
  runs: Run[]
}

export interface HomeStats {
  sessions: number
  steps: number
  failures: number
  defectsOpen: number
  defectsFiled: number
  passRate: number | null
  aiCostMonth: number
}

export interface DashboardData {
  /** Per session, oldest first. */
  sessions: { id: ID; title: string; at: number; passed: number; failed: number; tester: string; storyKey?: string; environment?: string; defects: number }[]
  /** Coverage: sessions and pass rate per linked story. */
  stories: { key: string; summary?: string; sessions: number; passed: number; failed: number; defects: number; lastAt: number }[]
  testers: { name: string; sessions: number; steps: number; defects: number; failures: number }[]
  severity: Record<string, number>
  runs: { at: number; status: string }[]
}

export interface ScriptResult {
  code: string
  path: string
  framework: ScriptFramework
  /** Maps each step id to the 1-based line it produced. */
  stepLines: Record<ID, number>
  envVars: string[]
  files: string[]
}

export interface ConnectionTestResult {
  ok: boolean
  message: string
}

export interface TrackerMeta {
  projects: { key: string; name: string }[]
  issueTypes: { id: string; name: string }[]
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error' | 'disabled'
  version?: string
  notes?: string
  message?: string
  /** Minimum-version cutoff reached: the user must update. */
  required?: boolean
}

export interface PluginInfo {
  id: string
  name: string
  version: string
  path: string
  enabled: boolean
  error?: string
  exporters: string[]
  trackers: string[]
}

export interface GuestReport {
  id: string
  title: string
  description: string
  url?: string
  email?: string
  browser?: string
  screenshot?: string
  createdAt: number
  status: 'new' | 'triaged' | 'dismissed'
}

export interface StoryRef {
  key: string
  summary: string
  type: string
  url: string
}

export type ExportFormat = 'html' | 'pdf' | 'docx' | 'xlsx' | 'csv'

/**
 * The full surface the preload bridge exposes as `window.tracewise`.
 * Every method maps to an IPC channel named `<namespace>:<method>`.
 */
export interface TracewiseApi {
  app: {
    info(): Promise<{ version: string; platform: string; arch: string; ffmpeg: boolean; pluginsDir: string; apiPort: number | null; build: 'community' | 'pro' }>
    openExternal(url: string): Promise<void>
    showWindow(): Promise<void>
    installVideoSupport(): Promise<void>
    feedback(message: string, includeDiagnostics: boolean): Promise<string>
    diagnostics(): Promise<string>
    releaseNotes(): Promise<{ version: string; notes: string } | null>
    openPath(path: string): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    update(patch: DeepPartial<Settings>): Promise<Settings>
    export(): Promise<string | null>
    import(): Promise<Settings | null>
    policy(): Promise<Policy | null>
  }
  license: {
    info(): Promise<LicenseInfo>
    activate(key: string): Promise<LicenseInfo>
    deactivate(): Promise<LicenseInfo>
    startTrial(): Promise<LicenseInfo>
    refresh(): Promise<LicenseInfo>
  }
  projects: {
    list(): Promise<Project[]>
    save(project: Project): Promise<Project>
    remove(id: ID): Promise<void>
  }
  sessions: {
    list(): Promise<Session[]>
    get(id: ID): Promise<SessionBundle | null>
    remove(id: ID): Promise<void>
    rename(id: ID, title: string): Promise<void>
    updateStep(step: Step): Promise<void>
    deleteStep(id: ID): Promise<void>
    stats(): Promise<HomeStats>
    defects(): Promise<Defect[]>
    dashboard(): Promise<DashboardData>
    search(question: string): Promise<{ answer: string; sessionIds: ID[]; usedAi: boolean }>
    addComment(sessionId: ID, stepId: ID, text: string): Promise<StepComment>
  }
  recorder: {
    start(input: StartSessionInput): Promise<Session>
    stop(): Promise<void>
    pause(): Promise<void>
    resume(): Promise<void>
    note(text: string, tag: NoteTag): Promise<void>
    markFail(text: string): Promise<void>
    screenshot(): Promise<void>
    toggleAssert(): Promise<void>
    assertUrl(): Promise<void>
    state(): Promise<RecorderState>
    focusBar(): Promise<void>
    /** Voice note; `transcript` is set when speech was turned into text on this computer. */
    voice(audio: ArrayBuffer, mime: string, transcript?: string): Promise<void>
    setListening(on: boolean): Promise<void>
    saveReplay(): Promise<void>
    /** Run a spoken or typed command ("click Sign in"). Free-form requests go to the Pro voice agent. */
    command(text: string): Promise<CommandResult>
  }
  speech: {
    /** Local speech-to-text models and whether each is downloaded. */
    models(): Promise<SpeechModelStatus[]>
    /** Download a model; progress arrives on 'speech:progress'. */
    download(id: string): Promise<void>
    remove(id: string): Promise<void>
    /** Speech-to-text through the "Voice transcription" AI route (the tester's own key). */
    transcribe(audio: ArrayBuffer, mime: string): Promise<string>
  }
  voice: {
    /** Pro: start a speech-to-speech conversation with the configured realtime provider. */
    realtimeStart(): Promise<void>
    /** Pro: 16-bit mono PCM at 16 kHz from the microphone. */
    realtimeAudio(pcm: ArrayBuffer): Promise<void>
    realtimeStop(): Promise<void>
    /** Pro: check the realtime provider's API key. */
    testRealtime(): Promise<ConnectionTestResult>
  }
  media: {
    url(id: ID): string
    saveAnnotated(sessionId: ID, stepId: ID | undefined, pngBase64: string): Promise<MediaItem>
    save(id: ID): Promise<string | null>
  }
  ai: {
    listModels(providerId: ID): Promise<ModelInfo[]>
    testProvider(providerId: ID): Promise<ConnectionTestResult>
    addProvider(p: Omit<ProviderConfig, 'id' | 'hasKey' | 'favorites'>, apiKey?: string): Promise<ProviderConfig>
    removeProvider(id: ID): Promise<void>
    usage(): Promise<UsageRecord[]>
    defaultPrompt(task: AiTask): Promise<string>
    previewPrompt(task: AiTask, system: string, sessionId: ID): Promise<string>
    cleanSteps(sessionId: ID): Promise<number>
    analyzeScreenshot(stepId: ID): Promise<string>
  }
  artifacts: {
    draftDefect(sessionId: ID, stepId: ID | null): Promise<{ draft: DefectDraft; usedAi: boolean; warning?: string }>
    saveDefect(defect: Defect): Promise<Defect>
    deleteDefect(id: ID): Promise<void>
    duplicates(title: string, kind: TrackerKind, fields: { projectKey?: string; target?: string }): Promise<DuplicateCandidate[]>
    testCases(sessionId: ID, useAi: boolean): Promise<{ cases: TestCase[]; usedAi: boolean; warning?: string }>
    script(sessionId: ID, useAi: boolean, framework?: ScriptFramework): Promise<ScriptResult & { usedAi: boolean; warning?: string }>
    saveScript(sessionId: ID, code: string): Promise<string | null>
    exportProject(sessionId: ID, framework?: ScriptFramework): Promise<string | null>
    exportReport(sessionId: ID, format: ExportFormat, language?: string): Promise<string | null>
    exportPlugin(sessionId: ID, exporterKey: string): Promise<string | null>
    exporters(): Promise<{ key: string; name: string; extension: string }[]>
    exportMedia(sessionId: ID, kind: 'har' | 'trace' | 'video'): Promise<string | null>
    email(sessionId: ID, to?: string): Promise<void>
    publish(sessionId: ID, kind: DocsKind): Promise<string>
    pushTestManagement(sessionId: ID, kind: TestMgmtKind, projectKey: string, folder?: string, planKey?: string): Promise<{ summary: string; url?: string; warnings: string[] }>
    testManagementProjects(kind: TestMgmtKind): Promise<{ key: string; name: string }[]>
    pullRequest(sessionIds: ID[], kind: RepoKind, repo: string, baseBranch?: string, path?: string): Promise<{ url: string; number: string }>
    repos(kind: RepoKind): Promise<{ key: string; name: string }[]>
    triggerCi(): Promise<string>
    summarize(sessionId: ID): Promise<string>
  }
  integrations: {
    save(id: IntegrationId, values: Record<string, string>, enabled: boolean, secret?: string): Promise<void>
    remove(id: IntegrationId): Promise<void>
    test(id: IntegrationId): Promise<ConnectionTestResult>
  }
  trackers: {
    meta(kind: TrackerKind, projectKey?: string): Promise<TrackerMeta>
    file(defectId: ID, kind: TrackerKind, fields: { projectKey?: string; issueType?: string; target?: string; labels?: string[]; priority?: string; components?: string[]; assignee?: string }): Promise<FileResult>
    findStories(query: string): Promise<StoryRef[]>
    sync(): Promise<{ updated: number; verified: number; errors: string[] }>
    transitions(defectId: ID): Promise<{ id: string; name: string }[]>
    transition(defectId: ID, transitionId: string): Promise<void>
  }
  runs: {
    replay(sessionId: ID, opts?: { attempts?: number; headless?: boolean }): Promise<Run>
    list(sessionId?: ID): Promise<Run[]>
    get(id: ID): Promise<Run | null>
    acceptHealing(runId: ID, stepIds?: ID[]): Promise<void>
    secrets(sessionId: ID): Promise<{ name: string; stored: boolean }[]>
    setSecret(name: string, value: string | null): Promise<void>
    verify(defectId: ID): Promise<Run>
  }
  suites: {
    list(): Promise<Suite[]>
    save(suite: Partial<Suite> & { name: string }): Promise<Suite>
    remove(id: ID): Promise<void>
    run(id: ID): Promise<Run>
  }
  platform: {
    plugins(): Promise<PluginInfo[]>
    setPluginEnabled(id: string, enabled: boolean): Promise<void>
    apiToken(): Promise<string>
    rotateApiToken(): Promise<string>
    webhookSecret(id: ID, secret: string | null): Promise<void>
    testWebhook(id: ID): Promise<number>
    audit(sinceDays?: number): Promise<AuditEntry[]>
    exportAudit(): Promise<string | null>
    cliInfo(): Promise<{ command: string; mcpConfig: string }>
    installOfflineUpdate(): Promise<boolean>
  }
  team: {
    signIn(email: string, password: string): Promise<void>
    register(input: { email: string; password: string; name: string; workspace?: string; invite?: string }): Promise<void>
    signInSso(workspace: string): Promise<void>
    signOut(): Promise<void>
    members(): Promise<{ id: string; name: string; email: string; role: Role }[]>
    invite(email: string, role: Role): Promise<{ inviteUrl: string }>
    setRole(userId: string, role: Role): Promise<void>
    pull(): Promise<void>
    push(): Promise<void>
    share(sessionId: ID, isPublic: boolean): Promise<string>
    syncComments(sessionId: ID): Promise<Step[]>
    guestReports(): Promise<GuestReport[]>
    triage(id: string): Promise<ID>
    permissions(): Promise<Record<string, boolean>>
  }
  updates: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    install(): Promise<void>
  }
  on(channel: EventChannel, listener: (payload: unknown) => void): () => void
}

export type EventChannel =
  | 'recorder:state'
  | 'recorder:step'
  | 'recorder:event'
  | 'recorder:prompt'
  | 'recorder:timebox'
  | 'updates:status'
  | 'settings:changed'
  | 'license:changed'
  | 'runs:progress'
  | 'defects:changed'
  | 'notice'
  | 'nav'
  | 'recorder:command'
  | 'speech:progress'
  | 'voice:realtime'

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K]
}

/** Namespaces and methods exposed over IPC; preload builds invokers from this list. */
export const API_METHODS = {
  app: ['info', 'openExternal', 'showWindow', 'installVideoSupport', 'feedback', 'diagnostics', 'releaseNotes', 'openPath'],
  settings: ['get', 'update', 'export', 'import', 'policy'],
  license: ['info', 'activate', 'deactivate', 'startTrial', 'refresh'],
  projects: ['list', 'save', 'remove'],
  sessions: ['list', 'get', 'remove', 'rename', 'updateStep', 'deleteStep', 'stats', 'defects', 'dashboard', 'search', 'addComment'],
  recorder: ['start', 'stop', 'pause', 'resume', 'note', 'markFail', 'screenshot', 'toggleAssert', 'assertUrl', 'state', 'focusBar', 'voice', 'setListening', 'saveReplay', 'command'],
  speech: ['models', 'download', 'remove', 'transcribe'],
  voice: ['realtimeStart', 'realtimeAudio', 'realtimeStop', 'testRealtime'],
  media: ['saveAnnotated', 'save'],
  ai: ['listModels', 'testProvider', 'addProvider', 'removeProvider', 'usage', 'defaultPrompt', 'previewPrompt', 'cleanSteps', 'analyzeScreenshot'],
  artifacts: [
    'draftDefect',
    'saveDefect',
    'deleteDefect',
    'duplicates',
    'testCases',
    'script',
    'saveScript',
    'exportProject',
    'exportReport',
    'exportPlugin',
    'exporters',
    'exportMedia',
    'email',
    'publish',
    'pushTestManagement',
    'testManagementProjects',
    'pullRequest',
    'repos',
    'triggerCi',
    'summarize',
  ],
  integrations: ['save', 'remove', 'test'],
  trackers: ['meta', 'file', 'findStories', 'sync', 'transitions', 'transition'],
  runs: ['replay', 'list', 'get', 'acceptHealing', 'secrets', 'setSecret', 'verify'],
  suites: ['list', 'save', 'remove', 'run'],
  platform: ['plugins', 'setPluginEnabled', 'apiToken', 'rotateApiToken', 'webhookSecret', 'testWebhook', 'audit', 'exportAudit', 'cliInfo', 'installOfflineUpdate'],
  team: ['signIn', 'register', 'signInSso', 'signOut', 'members', 'invite', 'setRole', 'pull', 'push', 'share', 'syncComments', 'guestReports', 'triage', 'permissions'],
  updates: ['status', 'check', 'install'],
} as const

export const MEDIA_SCHEME = 'tw-media'

/** Payloads of the 'voice:realtime' event (Pro realtime voice). */
export type RealtimeEvent =
  | { type: 'state'; state: 'connecting' | 'listening' | 'stopped' | 'error'; message?: string }
  | { type: 'heard'; text: string }
  | { type: 'reply'; text: string }
  /** 16-bit mono PCM at 24 kHz to play back. */
  | { type: 'audio'; pcm: ArrayBuffer }
  | { type: 'command'; result: CommandResult }
