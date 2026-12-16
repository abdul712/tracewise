<p align="center"><img src="build/icon.png" width="88" alt="Tracewise" /></p>

# Tracewise

Turn one manual testing session into every QA artifact: test cases, an execution report, defects filed in your tracker with evidence, and runnable Playwright, Cypress or Selenium tests. No browser extension needed.

**Free and open source, with every feature included.** There is one version: no paid editions, license keys, trials or seat limits.

Tracewise is a desktop app that opens a real Chrome or Edge window through Playwright and records what you do in it: every step with a semantic locator and screenshot, console errors, network failures and error toasts. When you stop, you review the timeline, draft defects with AI (or without it), and export everything.

> **Status:** every phase of the [spec](docs/SPEC.md) roadmap is built. See [spec coverage](docs/status.md) for what is verified end to end and what needs a live account.

## Features

**Record anywhere.**
- **Browser:** a real Chrome or Edge window through Playwright. No extension, and no changes to the app under test.
- **Embedded:** a WebView inside Tracewise, for quick checks.
- **Screen:** desktop and mirrored mobile apps, with OCR step names.

**Evidence without extra work.**
- **Every step:** semantic locators and a screenshot with the element highlighted.
- **Logs:** console errors, HTTP failures, error messages and slow requests, plus HAR and a Playwright trace.
- **Video and replay:** session video, and instant-replay clips of the minutes before each failure.
- **Voice commands:** say "type standard user into Username, then click Login" and Tracewise does it in the page and records the steps. Speech-to-text runs on your computer with open-source models (Moonshine, Whisper), free and offline.
- **Voice agent:** describe a task in your own words ("log in as the standard user and add two items to the cart") and an AI model plans and runs the steps. Hands-free listening and realtime speech-to-speech (OpenAI Realtime, Gemini Live, Phonic) work with your own API key.
- **Notes:** voice notes with transcription, and Problem / Question / Idea / Praise notes for exploratory charters.
- **Automatic checks:** visual anomalies, accessibility (axe-core) and performance on every page.

**Defects.**
- **Drafting:** AI writes the defect (an offline template works too) and links backend traces from Sentry, Datadog or New Relic.
- **Duplicates:** checks the tracker for open issues like this one before you file.
- **Filing:** templates with field mapping. One click files to Jira, Azure DevOps, GitHub, GitLab, Linear, YouTrack, ClickUp or Asana.
- **Sync:** tracker statuses sync both ways. Resolved issues are re-tested automatically.

**Tests from the same session.**
- **Formats:** manual test cases, plus automated tests in Playwright (with page objects, data-driven rows and reused login state), Cypress, or Selenium for Java, Python and C#.
- **Runnable output:** each export is a complete project with CI templates for GitHub Actions, GitLab, Bitbucket, Jenkins and Azure.
- **Replay:** replay verification flags flaky steps and heals broken locators. Regression suites grow from passed sessions.
- **Pull requests:** open one to GitHub, GitLab, Bitbucket or Azure Repos.

**Share.**
- **Reports:** PDF, HTML, Word, Excel and CSV, with branding, and translated reports.
- **Publishing:** email, Confluence, Notion and SharePoint.
- **Test management:** push to Xray, Zephyr Scale, TestRail, qTest, Testmo and Qase.
- **Team:** shareable session links, debrief comments, and a guest reporting portal.

**Any AI model.**
- **Providers:** Claude, OpenAI, OpenRouter, Gemini, Azure OpenAI, AWS Bedrock, Mistral, Groq, DeepSeek, Ollama, LM Studio, or any OpenAI-compatible endpoint.
- **Controls:** a model per task, fallbacks, a budget cap, and a local-only mode.

**Platform.**
- **Integration points:** local REST API, webhooks, a CLI for CI, an MCP server for AI agents, and a plugin SDK.
- **Self-hosted Team server and admin controls:** a Team server with roles, SSO (OIDC, SAML), audit log, admin policy lock, proxy and certificate support, retention, and an on-premises update mirror.

**Help built in.** 28 step-by-step guides in the app (press F1), a **?** on every screen that opens its guide, guide search in the command palette, and a one-minute product tour.

**Private by default.** Sessions are encrypted at rest with a key held in the OS keychain. Secrets are masked before any AI call, export or upload.

## Download

Get the installer for Windows, macOS or Linux from [GitHub Releases](https://github.com/abdul712/tracewise/releases/latest). The app updates itself from there.

Teams that want shared workspaces, SSO and shared sessions run the open-source [Team server](server/README.md) on their own infrastructure (Docker image included).

## Build from source

Requirements: Node.js 22+, and Google Chrome or Microsoft Edge installed.

```bash
npm install
npm run dev          # start the app with hot reload
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the app in development |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | Build, then record a real session end to end against a local test page |
| `npm run test:voice` | Build, then check voice and typed commands |
| `npm run test:server` | Team server tests (Node 22.13+) |
| `npm run test:sauce` | Full feature run against saucedemo.com |
| `npm run typecheck` | Type-check main, preload and renderer |
| `npm run dist` | Build installers for the current OS (NSIS, MSI, portable, DMG, AppImage) |

## Documentation

- [User guides](docs/guides/) (also in the app: **Help & guides**, or press F1)
- [Product specification](docs/SPEC.md)
- [Architecture and development guide](docs/architecture.md)
- [Spec coverage: what's built and what's verified](docs/status.md)
- [REST API, CLI, MCP server and plugins](docs/platform.md)
- [Enterprise deployment](docs/enterprise.md)
- [Team server](server/README.md)
- [Website](website/) (home, download, license, privacy)
- [Contributing](CONTRIBUTING.md) and the [Contributor License Agreement](CLA.md)

## Licence

Tracewise, including the Team server in `server/`, is open source under the [GNU AGPL v3.0](LICENSE). The plugin SDK in `sdk/` is under [Apache-2.0](sdk/LICENSE). Contributors sign the [CLA](CLA.md).

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, follow [SECURITY.md](SECURITY.md).
