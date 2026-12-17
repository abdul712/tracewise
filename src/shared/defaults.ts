import type { AiTask, ProviderKind, ReportBranding, Settings, TaskRoute } from './types'

export const PROVIDER_PRESETS: Record<
  ProviderKind,
  { label: string; baseUrl?: string; needsKey: boolean; local?: boolean; docs: string }
> = {
  anthropic: { label: 'Anthropic Claude', needsKey: true, docs: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', needsKey: true, docs: 'https://platform.openai.com/api-keys' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, docs: 'https://openrouter.ai/keys' },
  gemini: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    needsKey: true,
    docs: 'https://aistudio.google.com/apikey',
  },
  mistral: { label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, docs: 'https://console.mistral.ai/api-keys' },
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, docs: 'https://console.groq.com/keys' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', needsKey: true, docs: 'https://platform.deepseek.com/api_keys' },
  ollama: { label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', needsKey: false, local: true, docs: 'https://ollama.com' },
  lmstudio: { label: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', needsKey: false, local: true, docs: 'https://lmstudio.ai' },
  azure: { label: 'Azure OpenAI', needsKey: true, docs: 'https://learn.microsoft.com/azure/ai-services/openai/' },
  bedrock: { label: 'AWS Bedrock (Claude)', needsKey: false, docs: 'https://docs.aws.amazon.com/bedrock/' },
  custom: { label: 'OpenAI-compatible endpoint', needsKey: false, docs: '' },
}

export const AI_TASKS: { task: AiTask; label: string; hint: string }[] = [
  { task: 'steps', label: 'Step clean-up', hint: 'A fast, cheap model works well' },
  { task: 'defect', label: 'Defect writing', hint: 'Use a strong model' },
  { task: 'testCases', label: 'Test cases', hint: 'Use a strong model' },
  { task: 'script', label: 'Playwright scripts', hint: 'Use a strong coding model' },
  { task: 'vision', label: 'Screenshot analysis', hint: 'Needs a vision-capable model' },
  { task: 'summary', label: 'Session summaries', hint: 'A fast model works well' },
  { task: 'transcribe', label: 'Voice transcription', hint: 'Speech-to-text, e.g. whisper-1 or gpt-4o-transcribe' },
  { task: 'heal', label: 'Locator healing', hint: 'Fixes broken locators during replay' },
  { task: 'search', label: 'Session search', hint: 'Answers questions across sessions' },
  { task: 'translate', label: 'Report translation', hint: 'Rewrites reports in another language' },
  { task: 'voice', label: 'Voice agent', hint: 'Turns free-form requests into steps; a fast model works well' },
]

const route = (maxTokens: number, timeoutMs = 120_000): TaskRoute => ({
  primary: null,
  fallbacks: [],
  maxTokens,
  timeoutMs,
})

export const DEFAULT_REPORT_BRANDING: ReportBranding = {
  companyName: '',
  accent: '#6d5efc',
  footer: '',
  sections: { summary: true, environment: true, steps: true, screenshots: true, defects: true, failures: true, testCases: true, notes: true },
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  tourSeen: false,
  language: 'en',
  profile: { name: '', email: '' },
  appearance: { theme: 'system', accent: '#6d5efc', density: 'comfortable', fontScale: 1 },
  capture: {
    mode: 'browser',
    browser: 'chrome',
    screenshotMode: 'every-step',
    failOnConsoleError: true,
    failOnHttpStatus: 400,
    slowRequestMs: 10_000,
    ignoreConsole: ['favicon.ico', 'Download the React DevTools'],
    recordTrace: true,
    recordHar: true,
    video: false,
    replayMinutes: 2,
    visualChecks: true,
    a11yChecks: true,
    perfChecks: true,
    testIdAttributes: ['data-testid', 'data-test', 'data-test-id', 'data-cy', 'data-qa'],
    profileDir: '',
    screenRecordKeys: true,
  },
  masking: [
    { kind: 'selector', value: 'input[type=password]' },
    { kind: 'selector', value: '[data-private], [data-tracewise-mask]' },
    { kind: 'regex', value: '\\b\\d{4}[ -]?\\d{4}[ -]?\\d{4}[ -]?\\d{1,4}\\b' },
  ],
  hotkeys: {
    note: 'CommandOrControl+Shift+N',
    assert: 'CommandOrControl+Shift+A',
    fail: 'CommandOrControl+Shift+F',
    screenshot: 'CommandOrControl+Shift+S',
    pause: 'CommandOrControl+Shift+P',
    voice: 'CommandOrControl+Shift+V',
    replay: 'CommandOrControl+Shift+R',
    command: 'CommandOrControl+Shift+Space',
  },
  recorderLayout: 'floating',
  ai: {
    providers: [],
    routes: {
      steps: route(2_000, 60_000),
      defect: route(4_000),
      testCases: route(8_000),
      script: route(16_000, 180_000),
      vision: route(2_000),
      summary: route(2_000, 60_000),
      transcribe: route(1_000, 120_000),
      heal: route(1_000, 60_000),
      search: route(2_000, 90_000),
      translate: route(16_000, 180_000),
      voice: route(1_500, 30_000),
    },
    localOnly: false,
    redact: true,
    monthlyBudgetUsd: null,
    budgetAlertPct: 80,
    prompts: {},
    cleanSteps: false,
    analyzeScreenshots: false,
  },
  integrations: {},
  notifications: { slack: ['defect.filed', 'run.finished'], teams: ['defect.filed', 'run.finished'], email: ['verification.finished'] },
  webhooks: [],
  templates: { defects: [], defaultDefect: null, report: DEFAULT_REPORT_BRANDING },
  script: {
    framework: 'playwright-ts',
    locatorOrder: ['testid', 'role', 'label', 'placeholder', 'alt', 'title', 'text', 'css'],
    pageObjects: false,
    dataDriven: false,
    reuseLogin: true,
    naming: 'camel',
    folders: { tests: 'tests', pages: 'pages', data: 'data' },
  },
  replay: { attempts: 3, heal: true, aiHeal: true, headless: true, stepTimeoutMs: 10_000 },
  sync: { enabled: true, intervalMin: 10, verifyOnResolve: true, commentResults: true },
  api: { enabled: false, port: 4797 },
  voice: {
    engine: 'local',
    localModel: 'moonshine-base',
    language: '',
    confirm: false,
    agent: true,
    handsFree: false,
    silenceMs: 900,
    realtime: { enabled: false, provider: 'openai', model: 'gpt-realtime', voiceReplies: false },
  },
  enterprise: { proxy: '', proxyBypass: 'localhost,127.0.0.1', caCertPaths: [], retentionDays: 0, updateServerUrl: '' },
  updates: { channel: 'stable', auto: true },
  privacy: { crashReports: false },
  team: { serverUrl: '', workspaceId: '', user: null },
  plugins: [],
}

export const DEFAULT_PROMPTS: Record<AiTask, string> = {
  steps: `You turn raw browser events recorded during a manual test into short, readable test steps.
Rules:
- One line per input event, same order, same count.
- Imperative voice, e.g. "Click the Sign in button", "Enter the email address".
- Never include values marked [REDACTED] or secret.
Return JSON: {"steps": ["..."]}`,
  defect: `You are a senior QA engineer writing a defect report from a recorded test session.
Write precisely and neutrally. Use only facts present in the evidence; do not invent behaviour.
Steps to reproduce must be numbered actions a developer can follow from a clean state.
Pick severity: blocker (no workaround, blocks testing), critical (core function broken or data loss), major (feature broken, workaround exists), minor (cosmetic or edge case with low impact), trivial.
If console or network evidence points to a likely cause, add a one-sentence rootCauseHint.
Return JSON matching: {"title": string (under 90 chars, describes the symptom), "summary": string, "stepsToReproduce": string[], "expected": string, "actual": string, "severity": "blocker"|"critical"|"major"|"minor"|"trivial", "environment": string, "rootCauseHint": string}`,
  testCases: `You are a QA analyst. Turn the recorded session into one reusable end-to-end manual test case that covers the whole flow the tester performed, in order (for example "Buy a product: log in, add to cart, check out").
Give it a title that names the business scenario, and preconditions such as the environment, the test account role and the starting page.
Each step needs an action, optional test data, and an observable expected result. Keep every user action and every check; merge only exact repeats.
Do not include secret values; refer to them as "valid password" etc.
Return JSON: {"cases": [{"id": "TC-001", "title": string, "preconditions": string[], "steps": [{"action": string, "data": string, "expected": string}]}]}`,
  script: `You are an expert Playwright engineer. Improve the given Playwright Test script generated from a recording.
Keep every user action and assertion, in order. Prefer getByRole/getByLabel/getByTestId locators already present.
Add meaningful test names and short comments only where intent is unclear. Remove redundant waits.
Keep secrets as process.env variables. Return only the full TypeScript file, no Markdown fences.`,
  vision: `Describe any visible error, broken layout, overlapping elements or missing images in this screenshot in at most three sentences. If nothing looks wrong, reply "No visible issues."`,
  summary: `Summarise this test session for a stakeholder in under 120 words: what was tested, what passed, what failed, and the most important defect. Plain prose, no headings.`,
  transcribe: `Transcribe the tester's voice note verbatim.`,
  heal: `A Playwright locator from a recorded test no longer matches. Given the step, the old locators and a list of candidate elements from the current page, pick the element the step meant.
Return JSON: {"index": number (candidate index, or -1 if none fits), "reason": string}`,
  search: `You answer questions about recorded test sessions. Use only the sessions provided. Cite sessions by their [number]. If nothing matches, say so.
Return JSON: {"answer": string, "sessions": number[]}`,
  voice: `You drive a web browser for a manual tester who speaks requests. You see the page (URL, title, visible text and a numbered list of elements) and what has been done so far.
Reply with the next commands that move toward the request, using only elements that exist on the current page. If the page will change after an action (a click that navigates or submits), stop there: you will see the new page next.
Commands (JSON objects):
{"kind":"click","target":{"name":string,"role"?:string,"nth"?:number}} · {"kind":"fill","target":{...},"value":string} · {"kind":"select","target":{...},"value":string}
{"kind":"check","target":{...},"on":boolean} · {"kind":"press","key":"Enter"|"Tab"|"Escape"} · {"kind":"navigate","url":string} · {"kind":"scroll","direction":"down"|"up"}
{"kind":"assertText","text":string} · {"kind":"assertVisible","target":{...}} · {"kind":"assertUrl","expected":string} · {"kind":"note","tag":"note"|"problem"|"question"|"idea","text":string}
Targets use the element's visible name as listed; role is one of button, link, textbox, checkbox, radio, combobox, tab, menuitem.
Use values the tester gave. For sign-in on demo sites, use credentials shown on the page. Never invent passwords.
Return JSON: {"commands": [...], "done": boolean, "say": string (one short sentence for the tester)}`,
  translate: `Translate the given test report text into the requested language. Keep product names, URLs, code, numbers and placeholders unchanged. Return only the translation.`,
}
