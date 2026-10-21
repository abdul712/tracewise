---
title: Replay and self-healing
category: Tests and automation
order: 13
summary: Prove that a recorded flow passes, find flaky steps and fix broken locators.
topics: replay, flaky, healing, locators, attempts, accept fixes, verify
---

# Replay and self-healing

Replay runs your recorded steps again in a fresh browser. It shows that the generated test works before you share it.

## Replay a session

1. Open the **Replay** tab.
2. Set **Attempts** (for example 3). More attempts find flaky steps.
3. Optional: turn on **Show browser** to watch the run.
4. Click **Replay**.

If the session typed into password fields, enter the values under **Secrets for password fields**. Tracewise does not store them.

## Read the result

| Result | Meaning |
| --- | --- |
| **Passed** | Every attempt passed |
| **Flaky** | Some attempts passed and some failed. The step that changed is marked flaky. |
| **Failed** | A step failed in every attempt |

Click **Run again** to repeat the replay.

## Self-healing locators

When an element changed, Tracewise tries the other locators it recorded for that element. With **Heal with AI** on, an AI model then looks at the page and picks the most likely element.

Healed steps are marked. Click **Accept fixes** to save the new locators in the session, so the script and later replays use them.

To change healing and the number of attempts, go to [Settings → Scripts & replay](#/settings/script), under **Replay**.

> **Note:** Replay needs a browser-mode or embedded session. Replay is part of Tracewise Pro, and AI healing is part of Enterprise.
