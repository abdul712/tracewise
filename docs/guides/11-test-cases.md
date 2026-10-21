---
title: Manual test cases
category: Tests and automation
order: 11
summary: Use the test cases built from your session, and push them to test management.
topics: test cases, manual tests, xray, zephyr, testrail, qtest, testmo, qase, push
---

# Manual test cases

When you stop recording, Tracewise builds manual test cases from your steps. Open the **Test cases** tab.

Each test case has a title, preconditions, numbered steps and an expected result for each step. Your [assertions](guide:assertions) become expected results.

## Copy or export

- Click **Copy** to copy the cases as text.
- Click **Markdown** or **CSV** to save them as a file. Most test management tools can import CSV.

## Push to test management

1. Connect your tool in [Settings → Integrations](#/settings/integrations): Xray, Zephyr Scale, TestRail, qTest, Testmo or Qase.
2. In the session header, open **More actions** (the **⋯** button) and click **Push to test management…**.
3. Choose the **Tool**, the **Project** and the **Folder or section**.
4. Optional: enter a **Test plan key**.
5. Click **Push**.

Tracewise creates the test cases and a test run with the results of this session.

> **Note:** Pushing to test management is part of Tracewise Pro.
