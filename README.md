<p align="center"><img src="build/icon.png" width="88" alt="Tracewise" /></p>

# Tracewise

Turn one manual testing session into every QA artifact: test cases, an execution report, defects filed in Jira with evidence, and a runnable Playwright script. No browser extension needed.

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
- **Enterprise:** a self-hosted Team server with roles, SSO (OIDC, SAML), audit log, admin policy lock, proxy and certificate support, retention, and an on-premises update mirror.

**Help built in.** 28 step-by-step guides in the app (press F1), a **?** on every screen that opens its guide, guide search in the command palette, and a one-minute product tour.

**Private by default.** Sessions are encrypted at rest with a key held in the OS keychain. Secrets are masked before any AI call, export or upload.

## Editions

| Edition | Price | What it adds |
| --- | --- | --- |
| **Community** | Free, open source (AGPL-3.0) | Browser and embedded recording, logs and checks, defects to Jira, GitHub and Linear, test cases, Playwright tests, PDF/HTML/Markdown/CSV reports, any AI model, REST API, CLI, MCP and plugins |
| **Pro** | $99 per user per year, or $299 lifetime | Video and instant replay, voice notes, the voice agent and realtime voice, screen mode, replay and suites, Cypress and Selenium, five more trackers, test management, pull requests, Word and Excel, email |
| **Team** | $199 per user per year | The self-hosted Team server: workspaces, roles, templates, two-way sync, Slack and Teams, sharing and dashboards |
| **Enterprise** | Custom | SSO, audit log, admin policy, self-healing, fix verification, on-premises updates |

This repository builds the **Community** edition. Paid features show a "See plans" message in it. The Pro build adds a private package (`pro/`) and unlocks with a license key. See [tracewise.app/pricing](https://tracewise.app/pricing). Each seat covers 3 devices, and there is a 14-day trial and a 14-day refund window.

## Getting started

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
| `npm run test:community` | Build the Community edition and run the smoke test |
| `npm run typecheck` | Type-check main, preload and renderer |
| `npm run dist:community` | Build Community installers for the current OS (NSIS, MSI, portable, DMG, AppImage) |

## Documentation

- [User guides](docs/guides/) (also in the app: **Help & guides**, or press F1)
- [Product specification](docs/SPEC.md)
- [Architecture and development guide](docs/architecture.md)
- [Spec coverage: what's built and what's verified](docs/status.md)
- [REST API, CLI, MCP server and plugins](docs/platform.md)
- [Enterprise deployment](docs/enterprise.md)
- [Website](website/) (pricing, license, refunds, privacy)
- [Contributing](CONTRIBUTING.md) and the [Contributor License Agreement](CLA.md)

## Licence

The Community edition is open source under the [GNU AGPL v3.0](LICENSE). The plugin SDK in `sdk/` is under [Apache-2.0](sdk/LICENSE). Tracewise Pro, Team and Enterprise are proprietary and need a license key. Contributors sign the [CLA](CLA.md).
