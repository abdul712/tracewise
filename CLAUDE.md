# Tracewise

Electron desktop app that records a manual test session (Playwright browser, embedded WebView or whole screen) and produces test cases, reports, tracker defects and automated tests (Playwright, Cypress, Selenium). It is fully open source (AGPL-3.0) with every feature in one build: no editions, license keys or trials. The feature modules live in `src/main/extension/`; the self-hosted Team server is `server/`.

Docs: product spec `docs/SPEC.md` · in-app user guides `docs/guides/*.md` · spec coverage `docs/status.md` · architecture `docs/architecture.md` · REST/CLI/MCP/plugins `docs/platform.md` · enterprise `docs/enterprise.md` · feature modules `docs/architecture.md#feature-modules` · Team server `server/README.md` · website `website/` · `CONTRIBUTING.md`, `CLA.md`, `SECURITY.md`.

## Commands

- `npm run dev`: run with hot reload
- `npm test`: Vitest unit tests (`tests/`)
- `npm run typecheck`: main+shared (`tsconfig.node.json`) and renderer (`tsconfig.web.json`)
- `npm run test:e2e`: build, then `e2e/smoke.mjs` (local page). `npm run test:voice`: voice and typed commands (`e2e/voice.mjs`; `VOICE_WAV=…` adds real speech through a fake microphone). `SHOTS_DIR=…` keeps screenshots and reports.
- `npm run dist`: installers (`electron-builder.yml`, GitHub Releases)
- `npm run test:sauce`: full saucedemo.com run (`e2e/saucedemo.mjs`). `npm run test:server`: Team server tests (`server/`, Node ≥22.13)

## Layout

```
src/shared/      types.ts, api.ts (IPC contract), defaults.ts, integrations.ts (connector catalog),
                 codegen/ (plan → playwright + project scaffolds/CI; cypress, selenium via register.ts; registerGenerator for more), locators, testcases,
                 report, defect (templates, markdown/ADF/HTML), redact, guides.ts (front matter, Markdown → HTML, search),
                 voice.ts (command grammar), speech.ts (local speech model catalog)
src/main/        index.ts (desktop + headless --cli/--mcp + tracewise:// deep links), ipc.ts (handler registry),
                 features.ts (Extension contract: `ext`, canDo/requirePermission)
                 recorder/ core.ts + drivers/{browser,embedded}.ts + capture.js/checks.js (injected, ?raw)
                   + commands.ts (voice/typed commands → trusted input via driver.input)
                   + jpeg.ts + pagechecks.ts (visual/axe/perf)
                 ai/ gateway (routing, fallback, budget, transcribe) + providers (Anthropic SDK, Bedrock SDK, OpenAI-compatible)
                 integrations/ base, trackers/ (jira, github, linear + extension trackers), test
                 artifacts.ts (defects, cases, scripts, AI extras), share.ts (exports, guardExport),
                 exports.ts (pdf/html/md/csv; docx/xlsx via extension), plugins.ts,
                 api-server.ts (local REST), headless.ts (CLI + MCP), events.ts (domain bus),
                 webhooks.ts, audit.ts, policy.ts, network.ts, retention.ts, updater.ts, crash.ts, diagnostics.ts,
                 menu.ts (macOS menu; Help opens guides), speech.ts (model downloads, tw-models://)
                 extension/ index.ts (wires the modules), office, share, replay, runs, sync, notify, team,
                   voice/{agent, realtime (OpenAI Realtime, Gemini Live, Phonic)}, recorder/{video,ffmpeg,screen},
                   integrations/{testmgmt,repos,docs,messaging,observability,5 trackers}, integration-tests
src/renderer/    screens/ (Home, Sessions, Session, Defects, Suites, Reports, Settings + settings/*, RecorderBar,
                 ScreenCapture, Help), components/ (session/*, DefectComposer, Annotator, HelpLink, Tour…),
                 lib/{speech.ts, speech.worker.ts (Transformers.js), voice.ts (push-to-talk, hands-free, realtime)},
                 guides/ (bundles docs/guides via import.meta.glob ?raw), lib/{store.tsx,tour.ts}, i18n/
server/          Team server (Hono, node:sqlite): workspaces, roles, SSO, shares, guest portal, audit, update mirror
e2e/             smoke.mjs, voice.mjs, saucedemo.mjs
sdk/             @tracewise/plugin-sdk types + example plugin (Apache-2.0)
website/         static site: index, pricing (free), download, license, privacy
```

## Conventions

- **New IPC method:** add it to `TracewiseApi` and `API_METHODS` in `src/shared/api.ts`, then implement it in `handlers` in `src/main/ipc.ts`. Startup throws if a handler is missing. New push events go in `EventChannel` and the preload `EVENTS`.
- **Feature modules:** `src/main/extension/` plugs into the core only through `ext` in `src/main/features.ts` (`Extension`: handlers, start, deepLink, video, screenDriver, trackers, integrationTests, exportFormats, observabilityLinks, runs, voice, permissions). Its `handlers` merge over the core's per method. Read `ext` inside functions only (import cycle). Extension code imports core via `@main/…` and `@shared/…`. Extra codegen frameworks use `registerGenerator`. There are no editions or feature gates: do not add paywalls, license checks or upgrade prompts.
- **Integrations:** add an entry to `@shared/integrations` (fields, secret, categories). The settings card is generated from it. Secrets live in the keychain as `integration:<id>`. Implement the connector under `src/main/integrations/` and add its test to `integrations/test.ts`.
- **Secrets never reach the renderer.** Settings only carry `hasKey` / `hasSecret`.
- **Redaction:** anything sent to AI, exported, shared or uploaded goes through `redactText` / `redactDeep`.
- **Every AI feature needs a deterministic fallback** that works offline.
- **Anthropic calls use `@anthropic-ai/sdk`** (Bedrock uses `@anthropic-ai/bedrock-sdk`) with no `temperature`. The default model is `claude-opus-5-5`.
- **Steps are created synchronously** in `RecorderEngine.onAction`, and screenshots run on the queue. Failures attach to the last action step. Third-party request failures are warnings (`sameSite`).
- **Settings updates deep-merge.** Arrays are replaced. `REPLACE_KEYS` (`prompts`, `integrations`, `notifications`) are replaced wholesale. Admin policy (`policy.ts`) overrides locked keys.
- **Domain events** go on `bus` (`events.ts`). Notifications, webhooks, plugins, the audit log and REST SSE consume them.
- **User guides:** `docs/guides/NN-id.md` with front matter (`title`, `category` from `GUIDE_CATEGORIES`, `order`, `summary`, `topics`). They are bundled into the Help screen (`/help/:id`, F1, palette search). Links use `guide:<id>`, `#/settings/<section>` or `https:`; `[[Ctrl+K]]` renders keys; `> **Tip:**` renders a callout. Add `help="<id>"` to a screen's `PageHeader` (or `TAB_GUIDE` / `SECTION_GUIDE`) for its "?" button. `tests/guides.test.ts` fails on broken links or unknown guide ids, so update guides when UI labels change. Tour steps target `data-tour` attributes (`lib/tour.ts`).
- **Styling:** use design tokens only (`bg-panel`, `text-muted`, `border-line`, `bg-accent`…), defined in `styles.css`. Shared strings go through `t()` in `i18n/` (en, es).
- **Security:** IPC only answers Tracewise's own pages (`isAppUrl` in `windows.ts`). Anything from a recorded page is untrusted: page actions pass through `sanitizeEmitted`. In generated code, quote with `q()` and put text in comments through `commentText()` and CSS attribute values through `cssAttr()` (`@shared/locators`). In generated HTML, links go through `safeHref()` (`@shared/report`). Data leaving the machine (webhooks, notices) is redacted. Report vulnerabilities per `SECURITY.md`.
- **Commits and PRs:** never add `Co-Authored-By` or `Claude-Session` trailers to commit messages, and no Claude session links in PR descriptions.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `TRACEWISE_USER_DATA` | Isolated profile directory (tests) |
| `TRACEWISE_CDP_PORT` | Expose the recorded browser over CDP (e2e only) |
| `TRACEWISE_POLICY` | Override the admin policy file path |
| `MAIN_VITE_UPDATE_URL` | Build time: override the update feed (default GitHub Releases) |
| `MAIN_VITE_APTABASE_KEY`, `MAIN_VITE_SENTRY_DSN` | Build time: opt-in analytics and crash reports |
| `GH_TOKEN`, `AZURE_*` / `CSC_*`, `APPLE_*` | Release publishing and signing |
| Server: `JWT_SECRET`, `PUBLIC_URL`, `TRUST_PROXY`, `DATABASE_PATH`, `ALLOW_SIGNUP`, `UPDATES_DIR` | See `server/README.md` |

## Storage (userData)

- `vault.key`: data key, wrapped by the keychain
- `tracewise.db.enc`: encrypted SQLite (sessions, steps, events, defects, media, runs, suites, usage, audit)
- `media/<session>/<id>.bin`: encrypted screenshots, video, clips, audio, HAR and trace, served as `tw-media://<id>` with range support
- `secrets.json`, `settings.json` (`license.bin` from older versions is no longer read)
- `plugins/`
- `models/<id>/`: downloaded local speech models (Moonshine, Whisper)
