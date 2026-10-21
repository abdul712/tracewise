---
title: Status sync and fix verification
category: Defects
order: 10
summary: Keep defect status in sync with your tracker and re-test fixes automatically.
topics: defects screen, sync statuses, verify fix, resolved, guest reports
---

# Status sync and fix verification

## The Defects screen

Click **Defects** in the sidebar. It lists every defect from every session, with its severity, tracker key and status. Use **Filter defects** to narrow the list.

## Sync statuses

Click **Sync statuses** to read the latest status of each issue from your tracker. To sync automatically, go to [Settings → Scripts & replay](#/settings/script), turn on **Sync tracker statuses** and set the **Sync interval**.

To change the status of an issue from Tracewise, open **Defect actions** (the **⋯** button) on the defect.

## Verify a fix

When a developer resolves an issue, Tracewise can replay the steps to see if the bug is gone:

1. Open **Defect actions** on the defect.
2. Click **Verify fix now**.
3. Tracewise replays the session up to the failing step and shows **Passed** or **Failed**.

With **Comment the result on the issue** on, the result is added as a comment in your tracker.

### Verify automatically

In [Settings → Scripts & replay](#/settings/script), under **Tracker sync and fix verification**, turn on **Verify fixes when an issue is resolved**. Tracewise then verifies each fix when the status sync sees the issue move to Resolved or Done.

> **Note:** Fix verification needs a browser-mode session. Two-way status sync is part of Tracewise Team, and fix verification is part of Enterprise.

## Guest reports

With a team server, people outside your QA team can report problems through the guest portal. Their reports appear under **Guest reporting portal** on the Defects screen. See [Team workspace](guide:team).
