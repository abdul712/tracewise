---
title: Quick start
category: Getting started
order: 1
summary: Record your first session and get test cases, a report, a defect and a script in about two minutes.
topics: home, new session, onboarding, first session
---

# Quick start

Tracewise records what you do in a real browser. From one session you get manual test cases, an execution report, defects for your tracker and an automated test script.

## Record your first session

1. Click **New session** in the sidebar, or press [[Ctrl+N]] ([[⌘+N]] on a Mac).
2. Enter the **Start URL** of the app you test. To practise, use `https://www.saucedemo.com`.
3. Enter a **Session name**, for example "Checkout with a saved card".
4. Click **Start recording**. A Chrome or Edge window opens, and the recorder bar appears at the top of the screen.
5. Use the app as you normally do. Every click, field entry and page change becomes a step with a screenshot.
6. Click **Stop** in the recorder bar when you are done.

> **Tip:** You do not need a browser extension, and the app under test needs no changes.

## Review what you recorded

When you stop, Tracewise opens the session. Use the tabs at the top:

| Tab | What you get |
| --- | --- |
| **Steps** | Every step with its screenshot, locators and any errors |
| **Test cases** | An end-to-end manual test case built from your steps |
| **Script** | An automated test (Playwright by default) |
| **Video** | The session video and instant-replay clips |
| **Replay** | Re-runs the flow to prove the test passes |
| **Defects** | Defects drafted from this session |
| **Console & network** | Errors, failed requests and automatic checks |

## Next steps

- File a bug: see [Draft and file defects](guide:defects).
- Export a report: see [Reports and exports](guide:reports).
- Connect AI for better defect text: see [Set up AI models](guide:ai-setup).
- Connect Jira or another tracker: see [Connect integrations](guide:integrations).
