# Tracewise

Electron desktop app that records a manual test session (Playwright browser, embedded WebView or whole screen) and produces test cases, reports, tracker defects and automated tests (Playwright, Cypress, Selenium). It is open-core: this public repo is the Community edition (AGPL-3.0). Paid code lives in `pro/`, a separate private repo cloned into the checkout and git-ignored here, bundled as `@pro` in the Pro build. Editions are gated in `@shared/editions`; the Team server is `pro/server/`.

Docs: product spec `docs/SPEC.md` · in-app user guides `docs/guides/*.md` · spec coverage `docs/status.md` · architecture `docs/architecture.md` · REST/CLI/MCP/plugins `docs/platform.md` · enterprise `docs/enterprise.md` · open-core split `docs/architecture.md#community-and-pro-builds-open-core` · pro package `pro/README.md` · website `website/` · `CONTRIBUTING.md`, `CLA.md`, `SECURITY.md`.

## Commands

- `npm run dev`: run with hot reload
- `npm test`: Vitest unit tests (`tests/`)
- `npm run typecheck`: main+shared (`tsconfig.node.json`) and renderer (`tsconfig.web.json`)
- `npm run test:e2e`: build, then `e2e/smoke.mjs` (local page). `npm run test:voice`: voice and typed commands (`e2e/voice.mjs`; `VOICE_WAV=…` adds real speech through a fake microphone). `npm run test:community` builds Community and adds the edition checks. `SHOTS_DIR=…` keeps screenshots and reports.
- `npm run build:community` / `dist:community`: Community build and installers (`electron-builder.yml`, GitHub Releases)
- Pro (needs `pro/`): `npm run test:pro` (unit + typecheck), `test:sauce` (full saucedemo.com run), `test:server` (Team server, Node ≥22.13), `dist:pro` (`pro/electron-builder.yml`)

## Layout

```
src/shared/      types.ts, api.ts (IPC contract), defaults.ts, editions.ts, integrations.ts (connector catalog),
                 codegen/ (plan → playwright + project scaffolds/CI; registerGenerator for more), locators, testcases,
                 report, defect (templates, markdown/ADF/HTML), redact, guides.ts (front matter, Markdown → HTML, search),
                 voice.ts (command grammar), speech.ts (local speech model catalog)
src/main/        index.ts (desktop + headless --cli/--mcp + tracewise:// deep links), ipc.ts (handler registry),
                 pro.ts (ProExtension contract, ProOnlyError) + pro-stub.ts (Community: null)
                 recorder/ core.ts + drivers/{browser,embedded}.ts + capture.js/checks.js (injected, ?raw)
                   + commands.ts (voice/typed commands → trusted input via driver.input)
                   + jpeg.ts + pagechecks.ts (visual/axe/perf)
                 ai/ gateway (routing, fallback, budget, transcribe) + providers (Anthropic SDK, Bedrock SDK, OpenAI-compatible)
                 integrations/ base, trackers/ (jira, github, linear + pro lookup), test
                 artifacts.ts (defects, cases, scripts, AI extras), share.ts (exports, guardExport),
                 exports.ts (pdf/html/md/csv; docx/xlsx via pro), license.ts (BUILD, Community refusals), plugins.ts,
                 api-server.ts (local REST), headless.ts (CLI + MCP), events.ts (domain bus),
                 webhooks.ts, audit.ts, policy.ts, network.ts, retention.ts, updater.ts, crash.ts, diagnostics.ts,
                 menu.ts (macOS menu; Help opens guides), speech.ts (model downloads, tw-models://)
src/renderer/    screens/ (Home, Sessions, Session, Defects, Suites, Reports, Settings + settings/*, RecorderBar,
                 ScreenCapture, Help), components/ (session/*, DefectComposer, Annotator, Gate, HelpLink, Tour…),
                 lib/{speech.ts, speech.worker.ts (Transformers.js), voice.ts (push-to-talk, hands-free, realtime)},
                 guides/ (bundles docs/guides via import.meta.glob ?raw), lib/{store.tsx,tour.ts}, i18n/
pro/             PRIVATE repo (git-ignored). main/index.ts (ProExtension), office, share, replay, runs, sync, notify, team,
                 voice/{agent (voice agent), realtime (OpenAI Realtime, Gemini Live, Phonic)},
                 recorder/{video,ffmpeg,screen}, integrations/{testmgmt,repos,docs,messaging,observability,5 trackers},
                 shared/codegen (cypress, selenium, register), server/ (Team server), e2e/saucedemo.mjs, EULA.txt
sdk/             @tracewise/plugin-sdk types + example plugin (Apache-2.0)
website/         static site: index, pricing, download, license, refunds, privacy
```

## Conventions

- **New IPC method:** add it to `TracewiseApi` and `API_METHODS` in `src/shared/api.ts`, then implement it in `handlers` in `src/main/ipc.ts`. Startup throws if a handler is missing. New push events go in `EventChannel` and the preload `EVENTS`.
- **Open core:** `src/` must never import from `pro/`. Core reaches paid code only through `pro` in `src/main/pro.ts` (`ProExtension`: handlers, start, deepLink, video, screenDriver, trackers, integrationTests, exportFormats, observabilityLinks, runs, voice, permissions). Register a Community fallback in `ipc.ts` with `proOnly('…')`; `pro.handlers` override it. Read `pro` inside functions only (import cycle). Pro code imports core via `@main/…` and `@shared/…`. Extra codegen frameworks use `registerGenerator`. Prices live in `PLANS`/`REFUND_DAYS` (website must match, `tests/website.test.ts`).
- **Paid features:** add the feature to `FEATURES` in `@shared/editions`. Gate it in main with `requireFeature()` / `can()` and in the UI with `<Gate>` / `useFeature()`. Development builds unlock everything (`status: 'dev'`). Set `TRACEWISE_LICENSE_ENFORCE=1` to test gating.
- **Integrations:** add an entry to `@shared/integrations` (fields, secret, edition). The settings card is generated from it. Secrets live in the keychain as `integration:<id>`. Implement the connector under `src/main/integrations/` and add its test to `integrations/test.ts`.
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
| `TRACEWISE_LICENSE_ENFORCE` | Enforce licensing in development builds |
| `TRACEWISE_BUILD` | Build time: `community` forces the Community build even when `pro/` exists |
| `MAIN_VITE_BUILD` | Set by the build config (`pro` / `community`); read via `BUILD` in `license.ts` |
| `MAIN_VITE_UPDATE_URL` | Build time: override the update feed (Pro default `https://downloads.tracewise.app/pro`) |
| `MAIN_VITE_LICENSE_PUBLIC_KEY`, `MAIN_VITE_LICENSE_SERVER` | Build time: license verification key and server |
| `MAIN_VITE_APTABASE_KEY`, `MAIN_VITE_SENTRY_DSN` | Build time: opt-in analytics and crash reports |
| `GH_TOKEN`, `AZURE_*` / `CSC_*`, `APPLE_*` | Release publishing and signing |
| Server: `JWT_SECRET`, `PUBLIC_URL`, `LICENSE_PRIVATE_KEY(_FILE)`, `ADMIN_TOKEN`, `PADDLE_WEBHOOK_SECRET`, `LEMONSQUEEZY_WEBHOOK_SECRET`, `UPDATES_DIR`, `SMTP_*`, `MACHINES_PER_SEAT` (default 3) | See `pro/server/README.md` |

## Storage (userData)

- `vault.key`: data key, wrapped by the keychain
- `tracewise.db.enc`: encrypted SQLite (sessions, steps, events, defects, media, runs, suites, usage, audit)
- `media/<session>/<id>.bin`: encrypted screenshots, video, clips, audio, HAR and trace, served as `tw-media://<id>` with range support
- `secrets.json`, `settings.json`, `license.bin`
- `plugins/`
- `models/<id>/`: downloaded local speech models (Moonshine, Whisper)
