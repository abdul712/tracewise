---
title: Draft and file defects
category: Defects
order: 9
summary: Turn a failure into a complete defect and file it to your tracker.
topics: defect, bug, draft defect, file defect, jira, duplicates, severity, tracker
---

# Draft and file defects

## Draft a defect

You can start a defect in three ways:

- Click **Draft defect** in the session header.
- Select a failed step and click **Draft defect from this step**.
- Open the **Defects** tab of a session.

With an AI model, Tracewise writes the **Title**, **Steps to reproduce**, **Expected**, **Actual** and **Possible cause**. Without AI, it fills the same fields from a template.

## Check and complete the defect

1. Read the text and correct it.
2. Set **Severity** and **Priority**.
3. Choose the screenshots and video clips to attach. Click **Annotate** to mark up a screenshot.
4. Optional: turn on **Attach network log (HAR, redacted)**.
5. Look at **Possible duplicates**. Tracewise searches your tracker for similar open issues. If one matches, open it instead of filing a new one.

## File the defect

1. Choose the **Tracker**. You set it up in [Connect integrations](guide:integrations).
2. Set the tracker fields: **Issue type**, **Assignee**, **Labels** and **Components**.
3. Click **File to …** (for example **File to Jira**).

The defect gets the issue key and a link. It shows on the **Defects** screen.

> **Tip:** If your tracker needs extra fields, or you want the same layout every time, create a [defect template](guide:templates).

Jira, GitHub and Linear work in every edition. The other trackers and duplicate detection are part of Pro.

## Without a tracker

Copy the defect as Markdown, or export it with the session report.
