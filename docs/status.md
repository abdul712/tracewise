# Spec coverage

How every item in the [product spec](SPEC.md) maps to the code. **Verified** means a unit test, the server tests, or the end-to-end runs (`e2e/smoke.mjs` against a local page, and `e2e/saucedemo.mjs` against saucedemo.com) cover it. **Built** means it is implemented and typechecks, but it needs a live account or OS permission that the automated runs do not have.

## Capture

| Item | Status | Where |
| --- | --- | --- |
| Step recording: action, element, data, URL, screenshot | Verified | `recorder/core.ts`, `capture.js` |
| Console, network (HAR), Playwright trace, device and browser info, local storage | Verified | `drivers/browser.ts` |
| Synchronised video with console and network timeline | Verified (video stored) | `recorder/video.ts`, `session/VideoPanel.tsx` |
| Instant replay buffer (last N minutes) | Verified | `VideoCapture.clip`, `saveInstantReplay` |
| Voice notes with transcription | Built (local speech model, or a speech-to-text key) | `RecorderBar.tsx`, `lib/speech.ts`, `gateway.transcribe` |
| Voice and typed commands (Community): grammar, real input in the page, recorded as steps | Verified (`e2e/voice.mjs`: browser and embedded, spoken through a fake microphone) | `shared/voice.ts`, `recorder/commands.ts`, `capture.js` (`__twFind`) |
| Local speech-to-text: Moonshine and Whisper with Transformers.js, downloaded once, offline | Verified (Moonshine Tiny in `e2e/voice.mjs`) | `main/speech.ts`, `lib/speech.worker.ts` |
| Voice agent (Pro): free-form requests planned by the Voice agent model | Built (unit tests with a mocked model; not run against a live model) | `pro/main/voice/agent.ts` |
| Hands-free voice (Pro) | Verified (`e2e/voice.mjs`) | `lib/speech.ts` (`PhraseListener`) |
| Realtime voice (Pro): OpenAI Realtime, Gemini Live, Phonic with the tester's key | Built (protocol unit tests against a fake socket; not run against the live services) | `pro/main/voice/realtime.ts` |
| Screen mode for desktop or mobile apps (OCR steps) | Built (needs Screen Recording and Accessibility permission) | `drivers/screen.ts`, `screens/ScreenCapture.tsx` |
| Embedded mode (WebView) | Verified | `drivers/embedded.ts` |
| Pause, resume; domain allowlist | Verified (unit) | `core.ts`, `hostAllowed` |
| Custom metadata | Verified | `NewSessionDialog.tsx` |

## Exploratory testing

| Item | Status | Where |
| --- | --- | --- |
| Charters linked to Jira stories; time-boxed sessions | Built | Story picker, time box countdown in the recorder bar |
| Problem / Question / Idea / Praise notes with counts | Verified | Recorder bar counts, report "Notes" section |

## Detection

| Item | Status | Where |
| --- | --- | --- |
| Console errors, 4xx/5xx, failed requests, error toasts, timeouts | Verified (local 500, saucedemo lockout) | `drivers/*`, `capture.js` |
| Visual anomalies (broken or mismatched images, overlap, overflow, clipped text) | Verified (saucedemo `problem_user`) | `checks.js`, `pagechecks.ts` |
| Accessibility (axe-core) and performance (LCP, load, CLS) flags | Verified (runs) | `pagechecks.ts` |
| Third-party request failures are warnings, not failures | Verified | `sameSite` in drivers and replay |

## Review and defects

| Item | Status | Where |
| --- | --- | --- |
| Session editor with annotation (arrow, box, blur, text, callouts) | Verified | `Annotator.tsx` |
| Choose screens and clips per defect | Built | `DefectComposer.tsx` |
| Team debrief with comments on steps | Verified (server tests) | `team.ts`, share viewer |
| AI defect draft with root-cause hint; offline template | Verified (template) | `artifacts.draftDefect` |
| Duplicate detection | Built (needs a tracker) | `integrations/trackers/*.search` |
| Custom defect templates and field mapping per project | Verified (unit, `applyTemplate`) | `Templates.tsx`, `@shared/defect` |
| Two-way status sync, status changes from the app | Built (needs a tracker) | `sync.ts`, Defects screen |
| Trackers: Jira (Cloud and Data Center), GitHub, GitLab, Linear, Azure DevOps, YouTrack, ClickUp, Asana | Built | `integrations/trackers/` |

## Test artifacts

| Item | Status | Where |
| --- | --- | --- |
| Manual test cases | Verified | `@shared/testcases` |
| Execution report: PDF, HTML, Word, Excel, CSV; email; translated reports | Verified (all formats), email built | `exports.ts`, `share.ts` |
| Push to Xray, Zephyr Scale, TestRail, qTest, Testmo, Qase | Built | `integrations/testmgmt/` |
| Publish to Confluence, Notion, SharePoint | Built | `integrations/docs.ts` |

## Automation

| Item | Status | Where |
| --- | --- | --- |
| Playwright TypeScript or JavaScript with semantic locators | Verified: the generated project passes against saucedemo | `@shared/codegen` |
| Point-and-click assertions | Verified | `capture.js` assert mode |
| Page objects, data parameterisation, secrets as env vars, reused login state | Verified | `codegen/playwright.ts` |
| Replay verification and flaky-step flags | Verified | `replay.ts`, `ReplayPanel.tsx` |
| Self-healing locators (alternative locators, then AI) | Verified (alternative locators) | `replay.ts` |
| Cypress; Selenium Java, Python, C# | Verified (generated; Python compiles) | `codegen/cypress.ts`, `codegen/selenium.ts` |
| Pull requests to GitHub, GitLab, Bitbucket, Azure Repos; CI templates | CI templates verified, PRs built | `integrations/repos.ts`, `codegen/project.ts` |
| Re-run on Resolved to verify fixes; comment the result | Built | `runs.verifyDefect`, `sync.ts` |

## Insights and collaboration

| Item | Status | Where |
| --- | --- | --- |
| Dashboards: pass rate, defect density, coverage per story and tester | Verified (API) | `Reports.tsx`, `sessions.dashboard` |
| Regression suite that grows from passed sessions | Verified | `Suites.tsx`, `runs.ts` |
| Shareable session links and guest reporting portal | Verified (server tests) | `pro/server/` |
| Slack, Teams and email notifications | Built | `notify.ts`, `integrations/messaging.ts` |
| Observability links (Sentry, Datadog, New Relic) by time and trace id | Built | `integrations/observability.ts` |

## AI layer

| Item | Status | Where |
| --- | --- | --- |
| Providers: Anthropic, OpenAI, OpenRouter, Gemini, Mistral, Groq, DeepSeek, Azure OpenAI, AWS Bedrock, Ollama, LM Studio, OpenAI-compatible | Built | `ai/providers.ts` |
| Live model picker with search, favourites, context and price | Built | `ModelPicker.tsx` |
| Per-task routing, fallback chain, advanced limits | Verified (unit) | `ai/gateway.ts` |
| Versioned prompt library with preview against a session | Built | Settings → Prompts |
| Cost meter, budget cap and alert | Verified (unit) | gateway |
| Keys in the OS keychain; redaction; local-only mode | Verified (unit) | `secrets.ts`, `redact.ts` |
| Step clean-up, summaries, translation, vision checks, natural-language search | Search verified; others built | `artifacts.ts` |

## Platform and enterprise

| Item | Status | Where |
| --- | --- | --- |
| Plugin SDK (hooks, exporters, connectors) | Built (example plugin) | `plugins.ts`, `sdk/` |
| Webhooks and REST API | Verified (REST) | `api-server.ts`, `webhooks.ts` |
| CLI and MCP server | Verified | `headless.ts` |
| SSO (OIDC, SAML) | Built (redirect allowlist tested) | `pro/server/src/sso.ts` |
| Audit log; admin policy lock; proxy and custom certificates; retention and secure delete | Built | `audit.ts`, `policy.ts`, `network.ts`, `retention.ts` |
| Signed builds, auto-update, staged rollout, minimum version, release notes, offline package, update mirror | Built | `updater.ts`, `electron-builder.yml`, server `/updates` |
| Crash reporting (opt-in), analytics (opt-in), feedback with diagnostics | Built | `crash.ts`, `analytics.ts`, `diagnostics.ts` |

## Editions and licensing

| Item | Status | Where |
| --- | --- | --- |
| Community, Pro, Team, Enterprise feature gates | Built | `@shared/editions`, `Gate.tsx` |
| Signed license keys, offline verification, 7-day grace, read-only mode | Built | `license.ts` |
| Activation limits (3 devices per seat), deactivation, remote revocation, usage check-in, dashboard | Verified (server tests) | `pro/server/src/license.ts`, `/admin` |
| 14-day Pro trial | Built | `license.startTrial` |
| Paddle and Lemon Squeezy webhooks issue keys | Verified (server tests) | `pro/server/src/license.ts` |
| Roles and permissions | Verified (server tests) | `pro/main/team.ts`, server |
| Open-core split: Community build (AGPL) without paid code, Pro build with `pro/` | Verified (both typechecks, Community smoke 24/24 with edition checks, Pro smoke, saucedemo run on Pro, bundle scan in CI) | `src/main/pro.ts`, `pro/main/index.ts`, `electron.vite.config.ts` |
| Pricing, lifetime licenses, 14-day refunds, website | Built (`tests/website.test.ts` keeps prices in step) | `PLANS` in `@shared/editions`, `website/` |
| CLA for outside contributions | Built (needs legal review) | `CLA.md`, `.github/workflows/cla.yml` |

## Usability

| Item | Status |
| --- | --- |
| Command palette, remappable global hotkeys (including voice and instant replay) | Built |
| Guided first run, product tour, in-app user guides (28 guides, search, contextual help, F1) | Verified (`tests/guides.test.ts`, `e2e/smoke.mjs`) |
| Localisation | The language setting and catalogue mechanism work, with an English and Spanish catalogue for shared navigation. Most screen text is still inline English. |
| WCAG 2.2 AA | Keyboard use, ARIA roles and labels, focus rings and reduced motion are in place. No screen-reader audit has been done. |

## Not in this repository

- Paid modules: they are in `pro/`, a private repository that the public `.gitignore` excludes. Moved there: video and ffmpeg, screen mode, replay, runs and suites, two-way sync, notifications, the team client, test management, repos and PRs, docs publishing, messaging, observability, five trackers, Word and Excel, email, Cypress and Selenium, and the Team server.
- Hosted cloud services. The team server is self-hosted, and you deploy it with `pro/server/Dockerfile`.
- Legal review of the AGPL switch, the CLA, the EULA and the website policies (spec, "Open questions").
