---
title: Regression suites
category: Tests and automation
order: 14
summary: Group sessions into suites, run them together and grow them automatically.
topics: suites, regression, run suite, auto-add
---

# Regression suites

A suite is a group of sessions that you replay together, for example "Checkout regression".

## Create a suite

1. Click **Suites** in the sidebar.
2. Click **New suite**.
3. Enter a **Name** and choose a **Project**.
4. Optional: turn on **Auto-add passed sessions**. Every session in this project that ends with no failures is then added to the suite.
5. Click **Add sessions** to add existing sessions.

## Run a suite

Click **Run suite**. Each session is replayed and the suite shows passed, failed and flaky counts. Click a session to see its replay.

To run a suite from CI, use the [command line](guide:api-cli-mcp):

```bash
Tracewise --cli suite "Checkout regression"
```

The command ends with exit code 1 if the suite fails.

## Send a suite to your repository

Click **Pull request** to put every test in the suite into one project and open a pull request. See [Pull requests and CI](guide:pull-requests).

Regression suites are part of Tracewise Pro.
