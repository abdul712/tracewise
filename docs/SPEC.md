# Tracewise — Open-Core Product Spec

Oct 4, 2026 · @Abdul Rahim

## Overview

Tracewise is a premium desktop app that turns one manual testing session into every QA artifact: test cases, an execution report, defect reports filed in Jira, and a runnable Playwright script.

**Problem.** Testers capture screenshots by hand, write steps from memory, and rebuild the same flows later as automation. Browser-extension tools such as Jam and Marker.io solve part of this, but many companies block extensions.

**Target users**

- Manual and exploratory testers who want evidence captured automatically
- QA leads who need execution reports and coverage without chasing people
- Automation engineers who want recorded flows as clean Playwright code
- Agencies and freelancers who test client apps and report into many trackers

**Positioning.** An open-core product: the core app is free and open source on GitHub, and teams pay for collaboration, reporting and enterprise controls. No extension, no code changes to the app under test, every artifact from one session, and any AI model the user prefers. It must look and feel like a premium product, not an internal utility.

## Architecture decision

Build a cross-platform desktop app that launches and watches a real Chrome or Edge window through Playwright. This needs no extensions and no access to the app under test's code.

**Why desktop rather than web.** A web app cannot see clicks, console errors or network calls in other tabs. Screen sharing gives pixels only.

**Capture modes**

1. **Browser mode (default).** A browser window driven by Playwright gives full detail: the page structure, console, network, traces and stable selectors.
2. **Screen mode (fallback).** OS-level screenshots, video, keyboard and mouse events, and OCR. Use it for desktop apps, mobile mirroring, or anything outside a browser.
3. **Embedded mode (optional).** A built-in WebView for quick checks when launching a separate browser isn't wanted.

**Suggested stack**

| Layer | Choice | Why |
| --- | --- | --- |
| Shell | Tauri, or Electron | Tauri gives a small installer and low memory use; Electron has the larger ecosystem |
| UI | React + TypeScript, Tailwind, shadcn/ui or Radix, Framer Motion | Polished, accessible components and smooth motion |
| Recording engine | Playwright (Node sidecar) | Browser control, tracing, HAR files, codegen-quality selectors |
| Local data | SQLite + a file store for media | Works offline; sessions stay on the machine |
| AI | Provider-agnostic gateway (see AI layer) | Any model, swappable per task |
| Integrations | Plugin system with typed connectors | Jira first, others added without new releases |

## End-to-end workflow

One session, start to finish, produces every artifact.

1. **Start.** The tester picks a project, environment and build, then chooses a session type: scripted run, exploratory charter, or free test. They can pull a Jira story or test case, or launch the session straight from a Jira test execution.
2. **Test.** The tester works normally in the controlled browser. Each action becomes a step: action, element, data entered, screenshot, URL, and the console and network context. Video runs alongside, and a rolling buffer keeps the last 2 minutes ready for instant replay.
3. **Annotate as they go.** Hotkeys add notes tagged Problem, Question, Idea or Praise, voice notes, assertions ("verify text / visible / URL / API 200"), or Mark Fail.
4. **Detect failures.** Automatic triggers: console errors, HTTP 4xx/5xx responses, error toasts, timeouts and visual anomalies. Manual: the Mark Fail hotkey.
5. **Draft the defect.** AI writes the title, steps to reproduce, expected vs actual, severity and environment, and checks Jira for likely duplicates. The tester picks which screens and clips to attach.
6. **Review and file.** The tester annotates, edits, and files to Jira or another tracker with one click. Status then syncs back both ways.
7. **End the session.** Outputs: manual test cases, an execution report, a defect summary, and a Playwright script with page objects.
8. **Verify.** The generated script replays at once to prove it passes and flag flaky steps. Later it re-runs automatically when a linked bug moves to Resolved.
9. **Share.** Export to PDF, Word, Excel or HTML; push results to Xray or Zephyr; open a Bitbucket or GitHub pull request; post a summary to Slack or Teams.

## Design and UX

The app must look and feel premium, on a par with Linear, Raycast or Arc, never like a grey form-heavy internal tool. Design quality is a release requirement, not polish for later.

**Visual standards**

- A defined design system with tokens for color, type scale, spacing, radius and elevation. Light and dark themes, plus a high-contrast option.
- Modern type: Inter or Geist for the interface, JetBrains Mono for code and logs. Consistent 8-pixel spacing.
- Native-feeling window chrome: translucent sidebar (vibrancy or Mica), custom title bar, crisp icons (Lucide or Phosphor).
- Purposeful motion of about 150–250 ms for panels, toasts and step capture. Respect the operating system's reduced-motion setting.
- Empty states, onboarding and errors written and illustrated with care. No raw stack traces in front of users.

**Key screens**

- **Home:** recent sessions, open defects, quick start, coverage at a glance.
- **Floating recorder bar:** a compact, always-on-top pill showing timer, step count, error badge, and buttons for note, assert, fail, screenshot and pause.
- **Live timeline:** steps as cards with thumbnails, colored by status, with console and network events inline.
- **Session editor:** a three-pane layout of steps, media viewer with annotation tools, and details or AI panel.
- **Defect composer:** an AI draft beside the evidence, a duplicate warning, and tracker fields mapped automatically.
- **Script studio:** a code view of the generated Playwright test with a side-by-side step map and replay results.
- **Reports:** dashboards with pass/fail trends, defect density and coverage by Jira story.
- **Settings and integrations:** a card-based marketplace with a connection test on each card.

**Usability**

- A command palette (Ctrl/Cmd+K) and customizable global hotkeys.
- First run to first recorded session in under 2 minutes, with a guided tour.
- Accessible to WCAG 2.2 AA, fully usable by keyboard and screen reader.
- Built for localization from day one.

## Feature catalog

Features by module, with the phase each ships in (see Roadmap).

| Module | Feature | Phase |
| --- | --- | --- |
| Capture | Step recording: action, element, data, URL, screenshot per step | MVP |
| Capture | Console, network (HAR), Playwright trace, device and browser info, local storage | MVP |
| Capture | Synchronized video with console and network timeline | v2 |
| Capture | Instant replay buffer (last N minutes, no reproduction needed) | v2 |
| Capture | Voice notes with transcription | v2 |
| Capture | Voice and typed commands that act in the page and record the steps, with free local speech-to-text (Community); voice agent, hands-free and realtime speech-to-speech (Pro) | v3 |
| Capture | Screen mode for desktop or mobile apps (OCR-based steps) | v3 |
| Capture | Pause, resume, continue session; domain allowlist for auto-record | MVP |
| Capture | Custom metadata (app version, tenant, feature flags) | v2 |
| Exploratory | Charters linked to Jira stories; time-boxed sessions | v2 |
| Exploratory | Problem / Question / Idea / Praise notes with counts | v2 |
| Detection | Auto-flag console errors, 4xx/5xx, error toasts, timeouts | MVP |
| Detection | Visual anomaly checks (broken layout, overlaps, missing images) | v3 |
| Detection | Basic accessibility and performance flags per page | v3 |
| Review | Session editor with annotation (arrows, boxes, blur, callouts, text) | MVP |
| Review | Choose which screens and clips go into each defect | MVP |
| Review | Team debrief view with comments on steps | v3 |
| Defects | AI defect draft: title, steps, expected vs actual, severity, environment | MVP |
| Defects | Duplicate detection against existing Jira issues | v2 |
| Defects | Custom defect templates and field mapping per project | v2 |
| Defects | Two-way status sync with the tracker | v2 |
| Test artifacts | Manual test cases generated from recorded steps | MVP |
| Test artifacts | Execution report: pass/fail per step, evidence, environment | MVP |
| Test artifacts | Export to PDF, Word, Excel, HTML, CSV; email a session | v2 |
| Test artifacts | Push cases and runs to Xray, Zephyr, TestRail, qTest | v2 |
| Automation | Playwright TypeScript script with semantic locators | MVP |
| Automation | Point-and-click assertions while recording | MVP |
| Automation | Page objects, data parameterization, secrets as environment variables, reused login state | v2 |
| Automation | Replay verification and flaky-step flags | v2 |
| Automation | Self-healing locators (Playwright healer agent) | v3 |
| Automation | Other frameworks: Cypress, Selenium (Java, Python, C#) | v3 |
| Automation | Pull request to Bitbucket or GitHub; CI templates | v2 |
| Automation | Re-run on Jira "Resolved" to verify fixes; attach result | v3 |
| Insights | Dashboards: pass rate, defect density, coverage per story and tester | v2 |
| Insights | Regression suite that grows from passed sessions | v3 |
| Collaboration | Shareable session links and a guest reporting portal | v3 |
| Collaboration | Slack and Teams notifications | v2 |

## AI layer

The AI layer is provider-agnostic. Users connect any supported provider, pick a preferred model, and can choose a different model for each task.

**Supported providers**

- Anthropic Claude
- OpenAI
- Google Gemini
- OpenRouter, giving access to hundreds of models through one key
- Azure OpenAI and AWS Bedrock, for enterprise accounts
- Mistral, Groq and DeepSeek
- Local models through Ollama or LM Studio, for offline or restricted networks
- Any OpenAI-compatible endpoint, such as a company gateway

**Model settings**

- **Model picker.** Each provider's model list is fetched live, with search, favorites, and context size and price shown.
- **Per-task routing.** For example: a fast, cheap model to clean up step text; a strong model to write defects and scripts; a vision model to analyze screenshots; speech-to-text for voice notes.
- **Fallback chain.** If a provider fails or hits a rate limit, the next one in the chain takes over.
- **Temperature, max tokens and timeouts** are set per task, with sensible defaults hidden behind an "Advanced" toggle.
- **Prompt library.** Prompts for defects, test cases and scripts are editable and versioned, with team templates and a preview against a sample session.
- **Cost and usage meter.** Shows tokens and estimated cost per session and per month, with budget caps and alerts.
- **Bring your own key.** Keys are stored in the operating system's keychain and never written to logs or exports.
- **Privacy controls.** A redaction pass runs before any AI call. Optional local-only mode means no data leaves the machine.

**AI features**

- Turning raw events into readable steps
- Writing defects
- Duplicate detection
- Suggesting severity and priority
- Root-cause hints from console and network errors
- Generating and cleaning up test cases
- Writing and refactoring Playwright scripts
- Translating and rewriting reports
- Summarizing sessions for stakeholders
- Natural-language search across sessions

## Integrations and extensibility

Every integration is a connector card with its own settings, a connection test and field mapping. Jira ships first; the rest arrive without app rewrites.

| Category | Connectors |
| --- | --- |
| Defect trackers | Jira Cloud and Data Center, Azure DevOps, GitHub Issues, GitLab, Linear, YouTrack, ClickUp, Asana |
| Test management | Xray, Zephyr Scale, TestRail, qTest, Testmo, Qase |
| Source control and CI | Bitbucket, GitHub, GitLab, Azure Repos; Jenkins, GitHub Actions, Bitbucket Pipelines |
| Messaging | Slack, Microsoft Teams, email (SMTP) |
| Docs and knowledge | Confluence, Notion, SharePoint |
| Observability | Sentry, Datadog, New Relic (link a defect to backend errors by time and trace ID) |
| Automation | Webhooks, REST API, CLI, MCP server |

**Extensibility**

- **Plugin SDK.** Typed hooks such as on-step, on-failure, on-defect and on-export, plus custom exporters and connectors.
- **Webhooks and an outbound REST API** to feed any internal system.
- **CLI.** Run saved scripts, export reports, and trigger sessions from CI.
- **MCP server.** AI agents such as Claude can query sessions, defects and scripts.
- **Jira without plugins.** Uses the REST API with a personal token or OAuth, so no marketplace app install is needed.

## Customization

Everything a team would want to tune has a setting, but defaults work out of the box.

- **Workspace profiles.** Per project: environments and URLs, the tracker project, issue type, components, labels and default assignee.
- **Templates.** Layouts for defect reports, test cases and execution reports, with custom fields, company logo and branding.
- **Capture rules.** Screenshot on every step or on change only; video on or off; which errors count as failures; an ignore list for noisy console messages.
- **Masking rules.** CSS selectors, regular expressions and field types to blur or redact automatically.
- **Script output.** Language (TypeScript or JavaScript), locator preference order, page-object style, naming conventions, folder layout.
- **Hotkeys and recorder layout.** All shortcuts can be remapped. The recorder bar can be docked, floating or minimal.
- **Look and feel.** Themes, accent color, density (comfortable or compact), font size.
- **Roles and permissions** (team edition). Tester, lead, admin; who can file defects, edit templates or manage keys.
- **Import and export settings** as JSON so a whole team can share one setup.

## Security, privacy and enterprise

Data stays local by default; anything that leaves the machine is redacted first and goes only where the user configured.

- **Local-first storage.** Sessions are encrypted at rest. Retention policies and secure delete are included.
- **Redaction before sharing.** Passwords, tokens, card-like numbers and personal data are masked in screenshots, video, HAR files and logs before any AI call, export or tracker upload.
- **Secrets in the operating system's keychain.** API keys and tracker tokens are never stored in plain text.
- **Enterprise options:**
  - Single sign-on (SAML or OIDC)
  - Audit log
  - Proxy and custom certificate support
  - Admin-pushed policy files, for example to lock AI providers or force local-only mode
  - An installer that needs no admin rights
- **Signed builds** with automatic updates; an offline update package for locked-down networks.
- **Compliance-ready logging.** Who exported what and where, useful for SOC 2 or ISO 27001 audits.

## Distribution, updates and licensing

Tracewise ships from one codebase as a free, open-source Community edition and paid Pro, Team and Enterprise editions. Paid modules live in a private repository and are unlocked by a license key.

### Shared by both editions

- **Installer.** Per-user .exe built with NSIS that needs no admin rights. Also an MSI for IT deployment through Intune or Group Policy, and a portable .exe as a fallback for locked-down machines.
- **Code signing.** Every build is signed, through Microsoft's cloud signing service or a code-signing certificate, so Windows SmartScreen and antivirus tools don't flag it. If a macOS build ships, it is signed and notarized.
- **Auto-updates.** The app checks for updates at startup and every few hours, downloads quietly, and shows a "Restart to update" prompt. Each release has a signed update manifest; the Tauri updater or electron-updater verifies the signature before installing.
- **Release management:**
  - Stable and beta channels
  - Staged rollout at 10%, then 50%, then 100%, with a pause switch
  - A minimum-version cutoff that forces very old builds to update
  - In-app release notes after each update
- **Crash reporting.** Sentry, with stack traces only and no test data.

## Business model: open-core

The core recorder is free under AGPL-3.0, so testers adopt it bottom-up; companies pay for professional, team and enterprise features. There are two builds: the public Community build, and the Pro build (Community plus the private `pro/` package), which a license key unlocks for Pro, Team or Enterprise. Prices below are the launch prices; `PLANS` in `src/shared/editions.ts` and `website/pricing.html` hold the same values.

| Edition | Price | For | Includes |
| --- | --- | --- | --- |
| Community | Free, open source | Individual testers, freelancers, small teams | Recorder and step capture; console and network logs; failure detection; annotation; AI defect drafts with the user's own key (any provider, including local models); filing to Jira, GitHub Issues and Linear; manual test cases; execution report (PDF or HTML); basic Playwright export; plugin SDK |
| Pro | $99 per user per year, or $299 once for a lifetime license | Professional testers | Community features, plus video and instant replay, voice notes, the voice agent, hands-free and realtime voice, duplicate detection, page objects and replay verification, all export formats, pushing to Xray, Zephyr and TestRail, priority email support |
| Team | $199 per user per year | QA teams | Pro features, plus shared workspaces, templates and prompts; dashboards and coverage; two-way tracker sync; Slack and Teams alerts; roles; cloud session sharing and guest portal |
| Enterprise | Custom annual contract | Large organizations | Team features, plus single sign-on (SAML, OIDC, Active Directory), audit log, admin policy lock, on-premises update server, self-healing scripts, fix verification, SLA |

**Ground rules**

- The Community edition is fully usable on its own, offline, with the user's own AI key; it is not a crippled trial.
- Features never move from free to paid once released.
- Paid modules are in a private repository (`pro/`) under a commercial license and EULA. The public repository builds without them; core code reaches them only through the `ProExtension` contract in `src/main/pro.ts`.
- AGPL-3.0 stops a competitor from hosting a closed fork. Companies that cannot accept the AGPL can buy a commercial license.
- The plugin SDK stays under Apache-2.0, so plugins can use any license.
- Outside contributors sign a contributor license agreement (`CLA.md`), so paid editions can include community contributions.
- A paid seat is one named person on up to 3 devices. Refunds are available for 14 days after a purchase. A lifetime license includes updates for its major version.

**Go-to-market**

- Launch on GitHub with a polished README, demo video and one-click installers.
- Seed testing communities: Ministry of Testing, r/QualityAssurance, LinkedIn QA groups, Product Hunt.
- Publish tutorials (for example, "manual test to Playwright in 5 minutes").
- Grow from free to Team through in-app "invite your team" and shared reports that show the Tracewise name.

**Business risks**

- **Forks reselling the core.** *Mitigation:* keep differentiated features in paid modules; trademark the name.
- **Support load from free users.** *Mitigation:* GitHub Discussions for community support; private support only for paid plans.

### Licensing for paid editions

| Area | Approach |
| --- | --- |
| Access | A license key is entered at first launch. An optional account sign-in syncs settings across devices. |
| Licensing service | A hosted service such as Keygen, Cryptlex or LicenseSpring. Or self-hosted: the server signs licenses with a private key and the app verifies them offline with the embedded public key. |
| Payments | Paddle or Lemon Squeezy handle checkout, tax and invoices, and issue keys automatically through a webhook. |
| Plans | Community needs no key. Pro, Team and Enterprise keys unlock the paid modules, as listed under Business model. |
| Activation rules | Each key is bound to 3 machines per seat (`MACHINES_PER_SEAT` on the license server). Users can deactivate a machine to move to a new laptop. |
| Validation | Checks the license online at each launch. Allows a 7-day offline grace period, then switches to read-only mode. |
| Trials and expiry | A 14-day Pro trial with no card needed. Subscription expiry and renewal reminders. Remote revocation for refunds or abuse. |
| Usage tracking | License check-in sends the key, an anonymous machine ID, app version and operating system. A dashboard shows active users, versions and churn. |
| Analytics | Opt-in only, through Aptabase or PostHog. Anonymous feature counts. A telemetry toggle in Settings and a GDPR-ready privacy notice. |
| Update hosting | Community: GitHub Releases. Pro: https://downloads.tracewise.app/pro (`MAIN_VITE_UPDATE_URL` overrides). Enterprise customers can mirror updates to their own server. |
| Support | In-app feedback and bug reporting, with an optional diagnostics bundle the user reviews before sending. |

## Competitive differentiation

Each competitor covers one slice; Tracewise's edge is producing all artifacts from one session, without an extension, using any AI model.

| Product | Form | Strength | Gap Tracewise fills |
| --- | --- | --- | --- |
| [Tricentis qTest Explorer](https://docs.tricentis.com/qtest-saas/content/explorer_sessions/overview/desktop_explorer_quick_start_guide.htm) | Desktop recorder | Records every action, submits defects, generates manual cases and scripts | Older look, older frameworks (Selenium, Protractor), tied to qTest |
| [Xray Exploratory App](https://www.ministryoftesting.com/insights/community-stories-exploratory-testing-simplified-with-the-xray-exploratory-app) | Free desktop app | Charters, timeline notes, video, audio, PDF export, Jira link | Only captures what the tester chooses; no automatic steps or scripts |
| [Jam.dev](https://devtoollab.com/ai-tools/jam) | Browser extension | One-click bugs with console and network logs, instant replay, AI descriptions | Needs an extension; no test cases or automation |
| [Marker.io](https://toolradar.com/tools/marker-io) | Widget or extension | Annotation, session replay, data masking, two-way sync, AI rewrite | Needs a widget or extension; feedback-focused, not test execution |
| [Playwright agents](https://testdino.com/blog/playwright-ai-ecosystem) | Open-source framework | Planner, generator and healer agents | A developer tool with no manual-testing interface |

**Features we found in no competitor**

- One session produces the manual case, defect, execution report and Playwright script
- Duplicate-defect check before filing
- Fix verification by re-running the script when a defect is resolved
- A regression suite that grows from passed sessions
- Any AI provider, including local models

## Roadmap

Three phases, each shippable and usable on its own. Design quality is in scope from the first phase.

**MVP: record, report, file**

- Desktop shell, design system, recorder bar, live timeline
- Browser-mode capture of steps, screenshots, console, network and trace
- Automatic failure detection and the Mark Fail hotkey
- AI defect draft, annotation editor, Jira filing with attachments
- Manual test cases, execution report as PDF or HTML, and a basic Playwright script
- Choose between at least three AI providers (Claude, OpenAI, OpenRouter), with per-task model picks
- Community edition launch: public GitHub repo under AGPL-3.0, signed installers, auto-updates from GitHub Releases, opt-in analytics

**v2: complete testing workflow**

- Video, instant replay, voice notes, exploratory charters and tagged notes
- Duplicate detection, templates, two-way sync, more trackers and test-management tools
- Page objects, data parameterization, replay verification, pull requests to Bitbucket or GitHub
- Dashboards, Slack and Teams notifications, Word, Excel and CSV export, cost meter
- Paid editions: license keys, Pro and Team plans, payments and trials, private repository for paid modules

**v3: platform**

- Screen mode for desktop and mobile, visual and accessibility checks
- Self-healing scripts, Cypress and Selenium output, fix verification on Resolved
- Growing regression suite, team debriefs, guest portal
- Plugin SDK, CLI, MCP server, single sign-on and audit log

## Risks and open questions

**Risks**

- **IT policy.** Desktop installs may be restricted like extensions. *Mitigation:* a portable build that needs no admin rights, and a signed installer for IT approval.
- **Script quality.** Generated scripts are about 70–80% ready. *Mitigation:* a review step, replay verification, and flags on flaky steps.
- **Sign-in and SSO flows** inside a browser driven by Playwright. *Mitigation:* reuse the user's login state, or attach to an existing browser profile.
- **Data leakage to AI providers.** *Mitigation:* redaction by default, local-model option, admin policy lock.
- **Scope creep.** *Mitigation:* hold the MVP to record, report and file.

**Open questions**

- [ ] Name chosen: Tracewise. Check the domain, GitHub organization and trademark are free.
- [ ] Shell: Tauri or Electron?
- [ ] Licensing service for the Commercial edition: Keygen (hosted) or self-hosted signed licenses?
- [ ] Which Jira setup is the first target: Cloud or Data Center, with Xray or without?
- [ ] Which AI providers must the MVP support beyond Claude, OpenAI and OpenRouter?
- [ ] Pricing for the Pro and Team plans, and session limits on the Free plan?
