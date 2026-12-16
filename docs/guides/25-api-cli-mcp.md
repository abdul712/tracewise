---
title: API, CLI, MCP and plugins
category: Administration
order: 25
summary: Automate Tracewise from scripts, CI and AI assistants, and extend it with plugins.
topics: api, rest, cli, command line, mcp, ai assistant, plugins, webhooks, token
---

# API, CLI, MCP and plugins

Go to [Settings → API, CLI & plugins](#/settings/platform).

## Local REST API

1. Turn on **Enable the API**. The default **Port** is 4797.
2. Click **Copy token**.
3. Send the token with each request:

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" http://127.0.0.1:4797/api/v1/sessions
```

The API listens only on your own computer. Click **Rotate** to make a new token.

## Command line

The Tracewise app is also a command-line tool:

```bash
Tracewise --cli help
Tracewise --cli sessions
Tracewise --cli replay SESSION_ID --attempts 3
Tracewise --cli suite "Checkout regression"
Tracewise --cli export SESSION_ID --format pdf --out report.pdf
Tracewise --cli project SESSION_ID --framework cypress --out ./e2e
Tracewise --cli search "which sessions hit a 500?"
```

The **Command line** section shows the full path to use on your computer. When the app is open, the CLI uses the local API, so turn the API on first. On CI runners, set the token in the `TRACEWISE_API_TOKEN` environment variable.

## MCP server for AI assistants

AI assistants such as Claude can read your sessions and run replays through the Model Context Protocol. Copy the **MCP configuration** into your assistant's settings. The assistant can then list sessions, read steps, get scripts and reports, search, replay sessions and run suites.

## Webhooks

To send events to another system, add a webhook in [Settings → Notifications](#/settings/notifications). Events include `session.ended`, `step.failed`, `defect.filed` and `run.finished`. With a **Signing secret**, each request has an `X-Tracewise-Signature` header.

## Plugins

Plugins add exporters, trackers and actions that run on each step or failure.

1. Click **Open plugins folder**.
2. Copy the plugin folder into it.
3. Restart Tracewise and turn the plugin on under **Plugins**.

> **Warning:** Plugins run with full access to your computer. Install only plugins you trust.

To write a plugin, see `sdk/` in the Tracewise repository.
