# Architecture and development guide

## Process model

```
┌──────────────────────────────── Electron main process ────────────────────────────────┐
│ RecorderEngine (recorder/core.ts)                                                      │
│   ├─ BrowserDriver  ── Playwright ──► Chrome/Edge   (capture.js + checks.js injected)   │
│   ├─ EmbeddedDriver ── CDP ────────► Electron WebView (same scripts)                    │
│   └─ ScreenDriver   ── display capture + uiohook + Tesseract OCR                        │
│   └─ VideoCapture   ── JPEG frames → ring buffer / Playwright ffmpeg → VP8 WebM          │
│ db.ts (sql.js, AES-GCM file) · media.ts (encrypted files, tw-media:// with ranges)     │
│ ai/ gateway → Anthropic SDK · Bedrock SDK · OpenAI-compatible                            │
│ integrations/ trackers · testmgmt · repos · messaging · docs · observability           │
│ artifacts · share · exports · replay/runs · sync · license · team · plugins            │
│ events.ts bus ─► notify · webhooks · plugins · audit · REST SSE                         │
│ api-server.ts (127.0.0.1 REST) · headless.ts (--cli, --mcp)                             │
└──────────▲───────────────── IPC (API_METHODS) ─────────────────────────▲───────────────┘
           │                                                             │
   Renderer (React): screens, settings, recorder bar, screen-capture window
                                                                          │ HTTPS
                                                         Team server (pro/server/): accounts,
                                                         SSO, sharing, guest portal, audit,
                                                         licensing, update mirror
```

## Recording

1. **Drivers** report actions (`host.action`), events (`host.event`), navigations and video frames to `RecorderEngine`. The engine creates each step synchronously, so console and network events caused by an action attach to that action. Screenshots run on a queue.
2. **`capture.js`** runs in every page. It records click, change, keydown and blur in the capture phase. For each target it computes locators (configurable test-id attributes, role and name, label, placeholder, alt, title, text, and a unique CSS fallback) and keeps only the unique ones. It also detects error messages (error-specific selectors, plus generic alerts that contain error words), runs point-and-click assertion mode, and provides masking and healing helpers. It emits JSON strings, so the same script works with Playwright bindings and raw CDP `Runtime.addBinding`.
3. **`checks.js` and `pagechecks.ts`** look for visual anomalies (broken or mismatched images, overflow, overlapping controls, clipped text), run axe-core (WCAG 2.x AA, serious and critical issues), and measure Web Vitals (LCP, load, CLS), once per page path.
4. **Failure rules.** First-party HTTP status at or above the threshold, failed first-party requests, console errors, uncaught exceptions and error messages fail the last action step. Slow responses and visual issues mark it as a warning. Third-party failures (analytics, telemetry) are only warnings.
5. **Video.** Frames come from CDP screencast (browser and embedded modes) or display capture (screen mode). They stay in memory for N minutes. On the first failure of a step, or the instant-replay hotkey, the buffer is encoded to a WebM clip. With full video on, frames also stream into a session-long encoder. Encoding uses the LGPL ffmpeg that Playwright distributes, installed on demand.
6. **Voice notes.** The recorder bar records Opus audio. With the local engine the renderer transcribes it (see 7); otherwise the gateway's `transcribe` route (OpenAI, Azure, Groq or compatible endpoints) fills in the transcript afterwards.
7. **Voice and typed commands.** `@shared/voice` parses an instruction with a fixed grammar into `VoiceCommand`s ("click Login", "type x into Username", "verify text Products"). `RecorderEngine.command` runs them through `recorder/commands.ts`: `capture.js` finds the element (`__twFind`: accessible name, label, placeholder, test id and text, scored, with role hints and ordinals) and returns its centre, and the driver's `PageInput` clicks and types with trusted input (Playwright mouse and keyboard; CDP `Input.*` in embedded mode). The normal listeners then record the action, so a command produces exactly the step a manual action would. Spoken assertions call `__twAssert`, which emits an assert step, or the engine records a failed assertion step. Selects emit their step directly, because a `<select>` popup cannot be driven with synthetic input.
8. **Speech-to-text.** `main/speech.ts` downloads Moonshine or Whisper ONNX weights (8-bit) from Hugging Face into `<userData>/models` and serves them as `tw-models://local/<id>/…`. `lib/speech.worker.ts` runs them with Transformers.js and the bundled onnxruntime-web WASM (no CDN), so audio stays on the computer. Hands-free mode (Pro) splits the microphone into phrases with an energy detector (`PhraseListener`).
9. **Pro voice.** `pro.voice.agent` handles requests the grammar cannot read: it loops page outline (`__twOutline`) → the `voice` AI route → commands, until the model says it is done. Realtime voice (`pro/main/voice/realtime.ts`) streams 16 kHz PCM to OpenAI Realtime, Gemini Live or Phonic with the tester's key and maps their tool calls (`run_command`, `read_page`) onto the same commands.

## Code generation (`src/shared/codegen/`)

`buildPlan()` turns steps into framework-neutral operations:

- secrets become `TW_*` environment variables;
- with data-driven tests on, values become data keys;
- the login is detected (everything up to the submit after the first secret field).

Generators render the plan:

- **Playwright:** a single spec, or page objects plus `auth.setup` with `storageState` plus a JSON data file.
- **Cypress.**
- **Selenium:** Java (JUnit 5), Python (pytest) and C# (NUnit). Locators map to CSS or robust XPath.

`generateScript()` adds a runnable scaffold (config, package or build file, `.env.example`, README) and CI for GitHub Actions, GitLab CI, Bitbucket Pipelines, Jenkins and Azure Pipelines. `generateSuiteProject()` merges several sessions into one project for pull requests.

## Replay, healing, suites, fix verification

`replay.ts` executes the plan with `playwright-core` for N attempts, each in a fresh context. For each step it resolves the preferred locator. When that fails, it tries the other recorded locators, then (Enterprise) asks the `heal` model to choose from on-page candidates that `__twCandidates()` provides. First-party errors during a step fail it.

The verdict is one of three:

- **Passed:** every attempt passed.
- **Flaky:** results differ between attempts.
- **Failed:** a step fails in every attempt.

`runs.ts` stores runs, accepts healed locators, runs suites and runs `verifyDefect`. `verifyDefect` replays up to the failing step and comments the result on the tracker issue. `sync.ts` polls tracker statuses and triggers verification when an issue becomes resolved.

## Integrations

Every connector is declared in `@shared/integrations` (fields, secret, edition, categories). The settings marketplace renders cards from that catalogue, and `integrations/test.ts` gives each card a connection test.

| Connector type | Contract |
| --- | --- |
| Tracker | `TrackerConnector`: `test`, `meta`, `file`, `search` (duplicates), `statuses`, `comment`, `transitions`, `transition` |
| Test management | `TestMgmtConnector`: `test`, `projects`, `push` (cases plus a run with results) |

`repos.ts` opens pull requests on GitHub (Git data API, one commit), GitLab (commits API), Bitbucket (`/src` form upload) and Azure Repos (pushes API). It also triggers Jenkins jobs.

## AI gateway

`createGateway()` walks `primary → fallbacks` for each task. It skips non-local providers in local-only mode or once the budget is spent, and it redacts text before every call. It records usage and cost, alerts at the budget threshold, and supports a system-prompt override for prompt previews.

| Provider | Route |
| --- | --- |
| Anthropic | Official SDK, no sampling parameters |
| Bedrock | `AnthropicBedrockMantle` (`anthropic.` model ids) |
| Everything else | OpenAI-compatible `/chat/completions`, `/models` and `/audio/transcriptions` (Azure uses the v1 endpoint and the `api-key` header) |

## Editions and licensing

`@shared/editions` maps each paid feature to its minimum edition. The main process enforces it (`requireFeature`), and the UI explains it (`<Gate>`). `license.ts` verifies `TW1.<payload>.<Ed25519 sig>` keys offline. It validates online at launch (which is also the usage check-in), allows 7 days offline, and then switches to read-only mode. The 14-day trial is stored locally. The Team server issues keys, enforces activation limits (3 devices per seat by default) and handles payment webhooks.

## Community and Pro builds (open core)

The public repository is the Community edition (AGPL-3.0). The paid code lives in `pro/`, a separate private repository cloned into the public checkout and ignored by its `.gitignore`.

```
electron.vite.config.ts
  @pro → pro/main/index.ts      when pro/ exists and TRACEWISE_BUILD != community
  @pro → src/main/pro-stub.ts   otherwise (exports null)
  MAIN_VITE_BUILD = 'pro' | 'community'

src/main/pro.ts      ProExtension contract · pro (extension or { name: 'Community' }) · isProBuild
                     ProOnlyError / proOnly(what) · canDo / requirePermission
pro/main/index.ts    default-exports a ProExtension
```

- **Handlers.** `ipc.ts` registers Community fallbacks (`proOnly(...)`, which throws "… is part of Tracewise Pro"), then merges `pro.handlers` over them per namespace.
- **Hooks.** `pro.start(ctx)` starts replay progress, sync, notifications and the team client. `pro.deepLink` handles `tracewise://auth`.
- **Capabilities.** `video`, `screenDriver`, `trackers` (5 extra), `integrationTests`, `exportFormats` (docx, xlsx), `observabilityLinks`, `runs` (replay, runSuite for REST/CLI), `voice` (the voice agent), `permissions` (team roles). Core code checks each one and throws `ProOnlyError` when it is missing.
- **Codegen.** `registerGenerator(fw, …)` in `@shared/codegen/project`. Pro registers Cypress and Selenium. Without them, `FrameworkUnavailableError`.
- **Licensing.** In the Community build, `licenseInfo()` returns `build: 'community'`, `hasFeature` is always false, and trials and activation throw. The UI shows "See plans" (`PRICING_URL`).
- **Rule.** Read `pro` inside functions only, never at module top level. Pro modules import core modules that import `pro.ts`, so a top-level read sees an unfinished module.
- **Updates.** Community updates from GitHub Releases. Pro updates from `https://downloads.tracewise.app/pro` (`MAIN_VITE_UPDATE_URL` overrides). Both use the same app id, so Pro installs over Community and keeps the data.

## Team server

See `pro/server/README.md` (private). The app's `team.ts` covers sign-in (password or SSO through `tracewise://auth`), shared config pull and push, roles, sharing, debrief comments, guest-report triage and audit forwarding.

## Security

- **Windows:** sandboxed, context isolation, strict CSP, navigation locked.
- **Secrets:** encrypted with the OS keychain and the vault key. Settings only carry `hasKey`/`hasSecret`.
- **Data at rest:** encrypted, with secure delete and retention.
- **Redaction:** before AI calls, exports, uploads and shares.
- **Admin policy:** locks settings (`policy.ts`).
- **Plugins:** run with full trust and can be disabled.
- **SSO tokens:** only redirect to `tracewise://`.

## Testing

| Command | What it covers |
| --- | --- |
| `npm test` | Unit tests: codegen for every framework, locators, redaction, test cases, defects and templates, report escaping, Jira bodies, the gateway (routing, fallback, budget, redaction), editions, policy, trace ids, license verification, version compare |
| `npm run test:server` (Pro) | Accounts, invites, roles, sharing, guest portal, licensing limits and revocation, payment webhook signatures, SSO redirect allowlist |
| `npm run test:e2e` | Records a session against a local page that returns HTTP 500 |
| `npm run test:voice` | Voice and typed commands in browser and embedded modes, failed spoken assertions, Settings → Voice. With `VOICE_WAV` (a spoken "click login"), also downloads Moonshine Tiny and speaks through a fake microphone, push-to-talk and hands-free |
| `npm run test:community` | Community build: smoke test plus the edition checks (locked features show "See plans", replay and trials are refused) |
| `npm run test:pro` | Pro package unit tests and typecheck |
| `npm run test:sauce` (Pro) | Full feature run against saucedemo.com: recording, video, replay clips, assertions; the generated Playwright project run with `@playwright/test`; Cypress and Selenium output; replay and healing; lockout detection and defect draft; `problem_user` image anomaly; embedded mode; suites; PDF, Word, Excel, HTML and CSV; dashboards; search; REST; CLI; MCP |
