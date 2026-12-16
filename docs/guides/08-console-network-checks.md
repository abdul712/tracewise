---
title: Console, network and automatic checks
category: Reviewing
order: 8
summary: Understand what Tracewise detects for you and how to change what counts as a failure.
topics: console, network, har, errors, failures, accessibility, performance, visual anomalies, checks, third-party
---

# Console, network and automatic checks

Tracewise watches the page while you test. It marks a step as **failed** or **warning** when it finds a problem, so you do not have to look for errors yourself.

## What fails a step

| Problem | Result |
| --- | --- |
| A request to your own site returns HTTP 500 or higher | Failed |
| A request to your own site cannot connect | Failed |
| A console error or uncaught JavaScript exception | Failed |
| An error message appears on the page | Failed |
| A slow response | Warning |
| A broken image, overlapping controls, overflow or clipped text | Warning |
| An accessibility issue (serious or critical) | Warning |
| A slow page (LCP, load time) or layout shift (CLS) | Warning |
| A failure on a third-party site (analytics, ads, telemetry) | Warning only |

Problems are attached to the action that caused them.

## See the details

Open the **Console & network** tab. It lists every error, failed request, slow response and check result, with the step that caused it. Click an entry to open its step.

## Change what counts as a failure

Go to [Settings → Capture](#/settings/capture) and open **What counts as a failure**:

- **HTTP status at or above** — for example, set 400 to fail on client errors too.
- **Fail on console errors** — turn off for apps with noisy consoles.
- **Slow request threshold** — the time after which a response is slow.
- **Ignore console messages** — text to ignore, one rule for each message.

Under **Checks**, turn **Visual checks**, **Accessibility checks** and **Performance checks** on or off.

## Export technical files

From **More actions** (the **⋯** button) in the session header:

- **Export network log (HAR)** — open it in browser developer tools.
- **Export Playwright trace** — open it at `https://trace.playwright.dev`.
