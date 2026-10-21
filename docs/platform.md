# REST API, CLI, MCP server and plugins

## Local REST API

Turn it on in **Settings → API, CLI & plugins**. It listens on `127.0.0.1` only. Every request needs `Authorization: Bearer <token>`.

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/api/v1/health` | `{ ok }` |
| GET | `/api/v1/sessions` | Sessions, newest first |
| GET | `/api/v1/sessions/:id` | Session, steps, events, defects and runs |
| GET | `/api/v1/sessions/:id/script?framework=playwright-ts&project=1` | Generated test (or the full project) |
| GET | `/api/v1/sessions/:id/report?format=pdf\|html\|docx\|xlsx\|csv` | Report file |
| POST | `/api/v1/sessions/:id/replay` | Replay run (`{ attempts }`). Pro |
| GET | `/api/v1/defects`, `/runs`, `/runs/:id`, `/suites` | Lists |
| POST | `/api/v1/suites/:id/run` | Suite run. Pro |
| POST | `/api/v1/search` | Natural-language search (`{ query }`) |
| GET | `/api/v1/events` | Server-sent events for every domain event |

## Outbound webhooks

**Settings → Notifications → Outbound webhooks.** The events are `session.started`, `session.ended`, `step.recorded`, `step.failed`, `defect.filed`, `run.finished`, `verification.finished` and `export.created`. The body is `{ event, at, data }`. With a secret, `X-Tracewise-Signature: sha256=<hex HMAC of the body>`.

## CLI

The packaged app doubles as a CLI:

```bash
Tracewise --cli help
Tracewise --cli suite "Checkout regression"          # exit code 1 if it fails
Tracewise --cli replay <session-id> --attempts 3
Tracewise --cli export <session-id> --format pdf --out report.pdf
Tracewise --cli project <session-id> --framework cypress --out ./e2e
Tracewise --cli search "which sessions hit a 500?"
```

When the desktop app is open, the CLI talks to it through the local API, so turn the API on. On machines without a keychain (CI runners), pass the token as `TRACEWISE_API_TOKEN`. Otherwise it runs on its own without a window.

## MCP server

In the Community build, `suite`, `replay`, Cypress and Selenium (and the `replay_session` and `run_suite` MCP tools) return a "part of Tracewise Pro" error.

`Tracewise --mcp` speaks the Model Context Protocol on stdio. The tools are `list_sessions`, `get_session`, `list_defects`, `get_script`, `search_sessions`, `replay_session`, `list_suites`, `run_suite` and `get_report`. **Settings → API, CLI & plugins** shows the exact client configuration for your machine.

## Plugins

A plugin is a folder in `<userData>/plugins/<name>/` with a `package.json` whose `main` points at a CommonJS module that exports `activate(api)`. The types are in [`sdk/index.d.ts`](../sdk/index.d.ts) (`@tracewise/plugin-sdk`), and there is a working example in [`sdk/examples/markdown-exporter`](../sdk/examples/markdown-exporter).

```js
exports.activate = (api) => {
  api.on('on-failure', (step) => api.log('failed:', step.description))
  api.registerExporter({ id: 'md', name: 'Markdown', extension: 'md', render: ({ session, steps }) => … })
  api.registerTracker('mytracker', 'My tracker', (config) => ({ test, meta, file, search, statuses, comment, transitions, transition }))
}
```

The hooks are `on-step`, `on-failure`, `on-defect`, `on-export` and `on-session-end`. Plugins run in the main process with full trust, like editor extensions. Enable or disable each one in Settings.
