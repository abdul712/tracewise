<div align="center">

<img src="build/icon.png" width="120" alt="Tracewise logo" />

# Tracewise

**Test once by hand. Get every QA artifact.**

Record one manual test session in a real browser. Tracewise turns it into test cases, an execution report,<br />
defects with evidence filed in your tracker, and runnable Playwright, Cypress or Selenium tests.

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6c63ff.svg)](#download)
[![Electron](https://img.shields.io/badge/Electron-desktop-47848f.svg?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Playwright](https://img.shields.io/badge/Playwright-recorder-2ead33.svg?logo=playwright&logoColor=white)](https://playwright.dev/)
[![Exports](https://img.shields.io/badge/exports-Playwright%20%7C%20Cypress%20%7C%20Selenium-4f8cf5.svg)](docs/guides/12-automated-scripts.md)
[![MCP server](https://img.shields.io/badge/MCP-server-8a5cf6.svg)](docs/platform.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Website](https://abdul712.github.io/tracewise/) · [Features](#features) · [Screenshots](#screenshots) · [Download](#download) · [Build from source](#build-from-source) · [Documentation](#documentation) · [Contributing](#contributing)

<a href="https://github.com/abdul712/tracewise/releases/latest"><img src="https://img.shields.io/badge/Download-5b6cf7?style=for-the-badge&logo=github&logoColor=white" alt="Download" /></a>
<a href="docs/guides/01-quick-start.md"><img src="https://img.shields.io/badge/Get%20started-4f8cf5?style=for-the-badge&logo=readthedocs&logoColor=white" alt="Get started" /></a>
<a href="server/README.md"><img src="https://img.shields.io/badge/Team%20server-1f2937?style=for-the-badge&logo=docker&logoColor=white" alt="Team server" /></a>

<br />

<img src="website/assets/home.png" width="860" alt="Tracewise home screen with recent sessions, pass rate and draft defects" />

</div>

---

**Free and open source, with every feature included.** There is one version: no paid editions, license keys, trials or seat limits.

Tracewise is a desktop app that opens a real Chrome or Edge window through Playwright and records what you do in it: every step with a semantic locator and screenshot, console errors, network failures and error toasts. When you stop, you review the timeline, draft defects with AI (or without it), and export everything. No browser extension needed.

> **Status:** every phase of the [spec](docs/SPEC.md) roadmap is built. See [spec coverage](docs/status.md) for what is verified end to end and what needs a live account.

## How it works

| 1. Record | 2. Review | 3. Ship |
| :-- | :-- | :-- |
| Paste a URL and test as usual in a real browser, an embedded WebView or a screen capture. Speak or type commands if you like. | Tracewise lists every step with a screenshot, plus console and network issues, video and replay clips of each failure. | File defects with one click, export reports, and commit generated tests with CI, ready to replay as a regression suite. |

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

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="website/assets/defect.png" alt="Defect drafted from a failed step, with steps to reproduce and screenshot evidence" /><p align="center"><b>Defects with evidence.</b> Drafted from the failing step, ready to file.</p></td>
    <td width="50%"><img src="website/assets/script.png" alt="Generated Playwright test with page objects next to the step map" /><p align="center"><b>Generated tests.</b> Playwright with page objects, or Cypress and Selenium.</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="website/assets/replay.png" alt="Replay run that healed a broken locator and passed" /><p align="center"><b>Replay and self-healing.</b> Broken locators are healed and reviewed.</p></td>
    <td width="50%"><img src="website/assets/integrations.png" alt="Integrations settings listing Jira, Azure DevOps, GitHub, GitLab, Linear and more" /><p align="center"><b>Integrations.</b> Trackers, test management, CI, messaging and docs.</p></td>
  </tr>
</table>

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

## Tech stack

| Area | Built with |
| --- | --- |
| Desktop app | [Electron](https://www.electronjs.org/), TypeScript, [electron-vite](https://electron-vite.org/) and Vite, packaged with electron-builder and updated through electron-updater |
| Interface | React, React Router, Tailwind CSS, Radix UI, cmdk, sonner, motion, lucide icons; English and Spanish |
| Recording and checks | [Playwright](https://playwright.dev/) (playwright-core), axe-core for accessibility, uiohook-napi for screen recording input, tesseract.js for OCR |
| AI and voice | Anthropic SDK and Bedrock SDK, OpenAI-compatible providers, OpenAI Realtime, Gemini Live and Phonic; Transformers.js runs local Moonshine and Whisper models |
| Storage | SQLite through sql.js, encrypted, with the data key wrapped by the OS keychain |
| Exports and integrations | docx and exceljs for Word and Excel files, nodemailer, undici, zod, MCP SDK for the MCP server |
| Team server | [Hono](https://hono.dev/) on Node.js with node:sqlite, jose for JWT, node-saml for SSO |
| Testing | Vitest for unit tests, Playwright scripts for end-to-end tests |
| Crash reports | Sentry (opt-in) |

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
