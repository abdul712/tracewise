---
title: Manual test cases
category: Tests and automation
order: 11
summary: Use the end-to-end test case built from your session, download it in the format your tool imports, or push it to test management.
topics: test cases, manual tests, end-to-end, download, csv, excel, gherkin, xray, zephyr, testrail, qtest, testmo, qase, push
---

# Manual test cases

When you stop recording, Tracewise turns the session into one end-to-end manual test case. Open the **Test cases** tab.

The test case covers the whole flow, in the order you performed it, for example from login to checkout. It has a title, preconditions, numbered steps, test data and an expected result for each step.

- Your [assertions](guide:assertions) become the expected result of the step before them.
- Secret values, such as passwords, show as "valid secret value".
- Click **Rewrite with AI** for clearer wording. AI needs a model in [Settings → AI](#/settings/ai). Without AI, Tracewise uses the built-in version.

## Copy or download

- Click **Copy** to copy the test case as Markdown.
- Click **Download** and choose a format:

| Format | Use it for |
| --- | --- |
| CSV | Import into TestRail, Xray, Zephyr Scale, Testmo or Qase. One row per step. |
| Excel (.xlsx) | Import into qTest or another tool that reads spreadsheets, or attach to a ticket. |
| Markdown | Paste into Jira, Confluence, GitHub or a wiki. |
| Gherkin (.feature) | Import into Cucumber, Xray or Zephyr Scale as a BDD scenario. |
| JSON | Use in your own scripts or APIs. |

The download contains the test case that the tab shows, also after an AI rewrite. Tracewise masks secrets and personal data before it saves the file.

> **Tip:** When you import a CSV or Excel file, map the columns in your tool: **ID**, **Title**, **Preconditions**, **Step**, **Action**, **Data** and **Expected**.

## Push to test management

1. Connect your tool in [Settings → Integrations](#/settings/integrations): Xray, Zephyr Scale, TestRail, qTest, Testmo or Qase.
2. In the **Test cases** tab, click **Push to …**. You can also use **More actions** (the **⋯** button) in the session header, then **Push to test management…**.
3. Choose the **Tool**, the **Project** and the **Folder or section**.
4. Optional, for Xray: enter a **Test plan key**.
5. Click **Push**.

Tracewise creates the test case and a test run with the result of this session. The test case fails in the run when any recorded step failed.

If no test management tool is connected, the tab shows **Connect test management**. Click it to open the integrations settings.
