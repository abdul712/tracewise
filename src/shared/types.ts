// Domain types shared by the main process, preload bridge and renderer.

export type ID = string

export type SessionType = 'scripted' | 'exploratory' | 'free'
export type SessionStatus = 'recording' | 'paused' | 'ended'
export type StepStatus = 'passed' | 'failed' | 'warning' | 'info'
export type BrowserChannel = 'chrome' | 'msedge' | 'chromium'
/** browser: Playwright-driven Chrome/Edge. embedded: built-in WebView. screen: OS-level capture with OCR. */
export type CaptureMode = 'browser' | 'embedded' | 'screen'

/** A semantic locator, ordered from most to least preferred by the recorder. */
export type Locator =
  | { kind: 'testid'; value: string; attribute?: string }
  | { kind: 'role'; role: string; name?: string; exact?: boolean }
  | { kind: 'label'; value: string }
  | { kind: 'placeholder'; value: string }
  | { kind: 'text'; value: string }
  | { kind: 'alt'; value: string }
  | { kind: 'title'; value: string }
  | { kind: 'css'; value: string }
  | { kind: 'xpath'; value: string }
  /** Screen mode: a point on screen plus the OCR text found there. */
  | { kind: 'screen'; x: number; y: number; text?: string }

export type StepAction =
  | 'navigate'
  | 'click'
  | 'dblclick'
  | 'fill'
  | 'select'
  | 'check'
  | 'uncheck'
  | 'press'
  | 'upload'
  | 'assert'
  | 'note'
  | 'screenshot'
  | 'fail'
  | 'type'
  | 'voice'

export type AssertionKind = 'visible' | 'text' | 'url' | 'value' | 'api'

export type NoteTag = 'problem' | 'question' | 'idea' | 'praise' | 'note'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface StepComment {
  id: ID
  author: string
  text: string
  timestamp: number
}

export interface Step {
  id: ID
  sessionId: ID
  index: number
  action: StepAction
  /** Human-readable description, e.g. `Click "Sign in" button`. AI may refine it. */
  description: string
  locators: Locator[]
  /** Element summary captured at event time (tag, role, accessible name). */
  element?: { tag: string; role?: string; name?: string; inputType?: string }
  value?: string
  /** True when value came from a password/secret field; never shown, exported as an env var. */
  secret?: boolean
  key?: string
  assertion?: { kind: AssertionKind; expected?: string }
  noteTag?: NoteTag
  url: string
  pageTitle?: string
  screenshotId?: ID
  bbox?: Rect
  viewport?: { width: number; height: number }
  status: StepStatus
  /** Reasons this step was flagged (console error, HTTP 500, toast…). */
  flags: string[]
  timestamp: number
  /** Offset into the session video, in ms. */
  videoOffsetMs?: number
  /** Voice note audio and its transcript. */
  audioId?: ID
  transcript?: string
  comments?: StepComment[]
  /** Set when replay healed a broken locator. */
  healedFrom?: Locator
  /** Marked by replay as unstable across attempts. */
  flaky?: boolean
}

export type EventKind = 'console' | 'pageerror' | 'network' | 'requestfailed' | 'toast' | 'timeout' | 'visual' | 'a11y' | 'perf'

export interface CaptureEvent {
  id: ID
  sessionId: ID
  stepId?: ID
  kind: EventKind
  level: 'info' | 'warning' | 'error'
  text: string
  data?: {
    method?: string
    url?: string
    status?: number
    durationMs?: number
    resourceType?: string
    location?: string
    /** Correlation ids from response headers (traceparent, sentry-trace, x-request-id…). */
    traceId?: string
    requestId?: string
    rule?: string
    impact?: string
    selector?: string
    metric?: string
    value?: number
  }
  isFailure: boolean
  timestamp: number
}

export interface Environment {
  name: string
  baseUrl: string
}

export interface Project {
  id: ID
  name: string
  environments: Environment[]
  /** Hosts that are recorded automatically; empty means all. */
  allowlist: string[]
  tracker: TrackerProjectConfig
  templateId?: ID
  testManagement?: { kind: TestMgmtKind | null; projectKey?: string; folder?: string; planKey?: string }
  repo?: { kind: RepoKind | null; repo?: string; baseBranch?: string; path?: string }
  createdAt: number
}

export interface TrackerProjectConfig {
  kind: TrackerKind | null
  projectKey?: string
  issueType?: string
  components?: string[]
  labels?: string[]
  assignee?: string
  /** GitHub `owner/repo`, Linear team id, Azure DevOps project… */
  target?: string
}

export interface BrowserInfo {
  channel: BrowserChannel | 'embedded' | 'screen'
  version: string
  userAgent: string
  os: string
  viewport?: { width: number; height: number }
}

export interface Session {
  id: ID
  projectId: ID | null
  title: string
  type: SessionType
  mode?: CaptureMode
  charter?: string
  /** Exploratory time box in minutes. */
  timeboxMin?: number
  /** Linked story or test case, e.g. Jira PROJ-12. */
  storyKey?: string
  storyUrl?: string
  storySummary?: string
  environment?: string
  build?: string
  /** Custom metadata: app version, tenant, feature flags… */
  metadata?: Record<string, string>
  tester?: string
  startUrl: string
  status: SessionStatus
  browser?: BrowserInfo
  harMediaId?: ID
  traceMediaId?: ID
  videoMediaId?: ID
  videoStartedAt?: number
  localStorageSnapshot?: Record<string, string>
  summary?: string
  startedAt: number
  endedAt?: number
  stepCount?: number
  failureCount?: number
  /** Last replay verdict, used by suites and fix verification. */
  lastReplay?: { runId: ID; status: RunStatus; at: number }
  sharedUrl?: string
}

export type Severity = 'blocker' | 'critical' | 'major' | 'minor' | 'trivial'

export interface DefectDraft {
  title: string
  summary: string
  stepsToReproduce: string[]
  expected: string
  actual: string
  severity: Severity
  environment: string
  rootCauseHint?: string
  /** Links to backend errors (Sentry, Datadog, New Relic) near the failure. */
  observability?: { name: string; url: string }[]
}

export interface Defect extends DefectDraft {
  id: ID
  sessionId: ID
  stepId?: ID
  attachmentIds: ID[]
  tracker?: TrackerKind
  trackerKey?: string
  trackerUrl?: string
  trackerStatus?: string
  trackerResolved?: boolean
  lastSyncedAt?: number
  status: 'draft' | 'filed'
  templateId?: ID
  customFields?: Record<string, string>
  verification?: { status: RunStatus; runId: ID; at: number; commented?: boolean }
  createdAt: number
}

export interface DuplicateCandidate {
  key: string
  title: string
  url: string
  status?: string
  score: number
}

export type MediaKind = 'screenshot' | 'annotated' | 'har' | 'trace' | 'video' | 'clip' | 'audio' | 'export'

export interface MediaItem {
  id: ID
  sessionId: ID
  kind: MediaKind
  mime: string
  createdAt: number
  stepId?: ID
  /** Video and clips: wall-clock start and length. */
  startedAt?: number
  durationMs?: number
  label?: string
}

export interface TestCase {
  id: string
  title: string
  /** Recorded steps this case was built from (lets results be computed per case). */
  stepIds?: string[]
  preconditions: string[]
  steps: { action: string; data?: string; expected: string }[]
}

// ---------- Replay, suites, verification ----------

export type RunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'flaky' | 'error'

export interface StepResult {
  stepId: ID
  index: number
  description: string
  status: 'passed' | 'failed' | 'healed' | 'skipped'
  attempt: number
  durationMs: number
  error?: string
  healedLocator?: Locator
  screenshotId?: ID
}

export interface Run {
  id: ID
  kind: 'replay' | 'suite' | 'verify'
  sessionId?: ID
  suiteId?: ID
  defectId?: ID
  attempts: number
  status: RunStatus
  startedAt: number
  endedAt?: number
  results: StepResult[]
  /** Step ids that passed on some attempts and failed on others. */
  flakySteps: ID[]
  healed: { stepId: ID; from: Locator; to: Locator; accepted?: boolean }[]
  /** Child runs (suite runs reference one replay run per session). */
  children?: ID[]
  error?: string
}

export interface Suite {
  id: ID
  name: string
  projectId: ID | null
  sessionIds: ID[]
  /** Add every session that ends with no failures. */
  autoAdd: boolean
  createdAt: number
  lastRun?: { runId: ID; status: RunStatus; at: number }
}

// ---------- Templates ----------

export interface DefectTemplate {
  id: ID
  name: string
  titlePrefix: string
  sections: { summary: boolean; steps: boolean; expected: boolean; actual: boolean; environment: boolean; rootCause: boolean; observability: boolean }
  /** Extra tracker fields: Jira custom field id (or name) → value. `{metadata.KEY}` and `{session.build}` placeholders are filled in. */
  customFields: { field: string; value: string }[]
  /** Severity → tracker priority name. */
  priorityMap: Partial<Record<Severity, string>>
  labels: string[]
}

export interface ReportBranding {
  companyName: string
  /** Data URI of the logo shown on reports. */
  logo?: string
  accent: string
  footer: string
  sections: { summary: boolean; environment: boolean; steps: boolean; screenshots: boolean; defects: boolean; failures: boolean; testCases: boolean; notes: boolean }
}

// ---------- AI ----------

export type ProviderKind =
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'gemini'
  | 'mistral'
  | 'groq'
  | 'deepseek'
  | 'azure'
  | 'bedrock'
  | 'ollama'
  | 'lmstudio'
  | 'custom'

export interface ProviderConfig {
  id: ID
  kind: ProviderKind
  label: string
  baseUrl?: string
  /** Azure: API version. Bedrock: AWS region. */
  extra?: Record<string, string>
  enabled: boolean
  /** Whether an API key is stored in the keychain (the key itself never reaches the renderer). */
  hasKey: boolean
  favorites: string[]
}

export type AiTask = 'steps' | 'defect' | 'testCases' | 'script' | 'vision' | 'summary' | 'transcribe' | 'heal' | 'search' | 'translate' | 'voice'

export interface ModelRef {
  providerId: ID
  model: string
}

export interface TaskRoute {
  primary: ModelRef | null
  fallbacks: ModelRef[]
  maxTokens: number
  temperature?: number
  timeoutMs: number
}

export interface ModelInfo {
  id: string
  name: string
  contextWindow?: number
  /** USD per million tokens. */
  inputPrice?: number
  outputPrice?: number
  vision?: boolean
}

export interface UsageRecord {
  id: ID
  sessionId?: ID
  task: AiTask
  providerId: ID
  model: string
  inputTokens: number
  outputTokens: number
  costUsd: number | null
  timestamp: number
}

// ---------- Integrations ----------

export type TrackerKind = 'jira' | 'github' | 'linear' | 'azuredevops' | 'gitlab' | 'youtrack' | 'clickup' | 'asana'
export type TestMgmtKind = 'xray' | 'zephyr' | 'testrail' | 'qtest' | 'testmo' | 'qase'
export type RepoKind = 'github' | 'gitlab' | 'bitbucket' | 'azuredevops'
export type MessagingKind = 'slack' | 'teams' | 'email'
export type DocsKind = 'confluence' | 'notion' | 'sharepoint'
export type ObservabilityKind = 'sentry' | 'datadog' | 'newrelic'
export type CiKind = 'jenkins' | 'githubactions' | 'bitbucketpipelines' | 'gitlabci'
export type VoiceKind = 'openairealtime' | 'geminilive' | 'phonic'
export type IntegrationId = TrackerKind | TestMgmtKind | RepoKind | MessagingKind | DocsKind | ObservabilityKind | CiKind | VoiceKind

/** Stored state of one connector card. Secrets live in the keychain; only `hasSecret` is visible. */
export interface IntegrationState {
  enabled: boolean
  values: Record<string, string>
  hasSecret: boolean
}

export interface FileResult {
  key: string
  url: string
  attachmentsUploaded: number
  warnings: string[]
}

export type NotifyEvent = 'session.ended' | 'defect.filed' | 'run.finished' | 'verification.finished'

export interface Webhook {
  id: ID
  url: string
  events: NotifyEvent[] | ['*']
  enabled: boolean
  hasSecret: boolean
}

// ---------- Settings ----------

export type ThemePref = 'system' | 'light' | 'dark' | 'high-contrast'

export interface MaskRule {
  kind: 'selector' | 'regex'
  value: string
}

export interface Hotkeys {
  note: string
  assert: string
  fail: string
  screenshot: string
  pause: string
  voice: string
  replay: string
  /** Push-to-talk for voice commands. */
  command: string
}

/** Speech-to-speech services for the Pro realtime voice mode (the tester's own API key). */
export type RealtimeVoiceProvider = 'openai' | 'gemini' | 'phonic'

export interface VoiceSettings {
  /** Where speech is turned into text: on this computer (free) or the "Voice transcription" AI route. */
  engine: 'local' | 'cloud'
  /** Local model id from SPEECH_MODELS. */
  localModel: string
  /** Spoken language for multilingual models ('' = detect). */
  language: string
  /** Show what was heard before running it. */
  confirm: boolean
  /** Pro: free-form requests ("log in as the standard user") go to the AI voice agent. */
  agent: boolean
  /** Pro: listen continuously and act on each phrase after a pause. */
  handsFree: boolean
  /** Pro: silence (ms) that ends a phrase in hands-free mode. */
  silenceMs: number
  /** Pro: talk to a speech-to-speech model instead (needs that service's API key). */
  realtime: { enabled: boolean; provider: RealtimeVoiceProvider; model: string; voiceReplies: boolean }
}

export interface PromptTemplate {
  task: AiTask
  system: string
  version: number
  updatedAt: number
  /** Earlier versions, newest first. */
  history?: { system: string; version: number; updatedAt: number }[]
}

export type ScriptFramework = 'playwright-ts' | 'playwright-js' | 'cypress' | 'selenium-java' | 'selenium-python' | 'selenium-csharp'

export type Edition = 'community' | 'pro' | 'team' | 'enterprise'
export type Role = 'tester' | 'lead' | 'admin'

export interface Settings {
  onboarded: boolean
  /** The product tour was finished or dismissed. */
  tourSeen: boolean
  language: string
  profile: { name: string; email: string }
  appearance: {
    theme: ThemePref
    accent: string
    density: 'comfortable' | 'compact'
    fontScale: number
  }
  capture: {
    mode: CaptureMode
    browser: BrowserChannel
    screenshotMode: 'every-step' | 'on-change'
    failOnConsoleError: boolean
    failOnHttpStatus: number
    slowRequestMs: number
    ignoreConsole: string[]
    recordTrace: boolean
    recordHar: boolean
    video: boolean
    replayMinutes: number
    visualChecks: boolean
    a11yChecks: boolean
    perfChecks: boolean
    /** Attributes treated as test ids, first one is used by generated scripts. */
    testIdAttributes: string[]
    /** Reuse a browser profile (keeps SSO sessions). Empty = fresh profile. */
    profileDir: string
    screenRecordKeys: boolean
  }
  masking: MaskRule[]
  hotkeys: Hotkeys
  recorderLayout: 'floating' | 'docked' | 'minimal'
  ai: {
    providers: ProviderConfig[]
    routes: Record<AiTask, TaskRoute>
    localOnly: boolean
    redact: boolean
    monthlyBudgetUsd: number | null
    budgetAlertPct: number
    prompts: Partial<Record<AiTask, PromptTemplate>>
    cleanSteps: boolean
    analyzeScreenshots: boolean
  }
  integrations: Partial<Record<IntegrationId, IntegrationState>>
  notifications: Record<MessagingKind, NotifyEvent[]>
  webhooks: Webhook[]
  templates: { defects: DefectTemplate[]; defaultDefect: ID | null; report: ReportBranding }
  script: {
    framework: ScriptFramework
    locatorOrder: Locator['kind'][]
    pageObjects: boolean
    dataDriven: boolean
    reuseLogin: boolean
    naming: 'camel' | 'snake' | 'pascal'
    folders: { tests: string; pages: string; data: string }
  }
  replay: { attempts: number; heal: boolean; aiHeal: boolean; headless: boolean; stepTimeoutMs: number }
  sync: { enabled: boolean; intervalMin: number; verifyOnResolve: boolean; commentResults: boolean }
  api: { enabled: boolean; port: number }
  voice: VoiceSettings
  enterprise: {
    proxy: string
    proxyBypass: string
    caCertPaths: string[]
    retentionDays: number
    updateServerUrl: string
  }
  updates: { channel: 'stable' | 'beta'; auto: boolean }
  privacy: { analytics: boolean; crashReports: boolean }
  team: { serverUrl: string; workspaceId: string; user: { id: string; name: string; email: string; role: Role } | null }
  plugins: { id: string; enabled: boolean }[]
}

export interface RecorderState {
  sessionId: ID | null
  status: SessionStatus | 'idle'
  mode?: CaptureMode
  startedAt: number | null
  pausedMs: number
  stepCount: number
  errorCount: number
  assertMode: boolean
  lastStep?: Step
  timeboxMin?: number
  noteCounts?: Record<NoteTag, number>
  listening?: boolean
}

// ---------- Licensing & policy ----------

export interface LicenseInfo {
  edition: Edition
  status: 'none' | 'trial' | 'active' | 'grace' | 'expired' | 'readonly' | 'revoked' | 'dev'
  key?: string
  email?: string
  seats?: number
  expiresAt?: number
  trialEndsAt?: number
  lastValidatedAt?: number
  machineId: string
  message?: string
  /** The free Community build has no paid features; keys and trials unlock the Pro build. */
  build?: 'community' | 'pro'
}

/** Admin-pushed policy file. Any key present here locks the matching setting. */
export interface Policy {
  source?: string
  localOnly?: boolean
  allowedProviders?: ProviderKind[]
  analytics?: boolean
  crashReports?: boolean
  updateServerUrl?: string
  updateChannel?: 'stable' | 'beta'
  proxy?: string
  retentionDays?: number
  disableExport?: boolean
  teamServerUrl?: string
  allowedTrackers?: TrackerKind[]
}

export interface AuditEntry {
  id: ID
  at: number
  actor: string
  action: string
  target: string
  detail?: string
}
