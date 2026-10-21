---
title: Pull requests and CI
category: Tests and automation
order: 15
summary: Send generated tests to GitHub, GitLab, Bitbucket or Azure Repos with CI ready to run.
topics: pull request, github, gitlab, bitbucket, azure repos, ci, jenkins
---

# Pull requests and CI

## Before you start

Connect your repository host in [Settings → Integrations](#/settings/integrations): GitHub, GitLab, Bitbucket or Azure Repos. The token needs permission to create branches and pull requests.

## Open a pull request

1. In the **Script** tab of a session (or on a suite), click **Pull request**.
2. Choose the **Provider** and the **Repository**.
3. Set the **Base branch**, for example `main`.
4. Set the **Folder in repo**, for example `tests/e2e`.
5. Click **Open pull request**.

Tracewise creates a branch with one commit that contains the tests and CI file, and opens the pull request. A link to it appears when it is done.

## CI

The exported project contains CI files for GitHub Actions, GitLab CI, Bitbucket Pipelines, Jenkins and Azure Pipelines. Add the values from `.env.example` as secrets in your CI system.

To start a Jenkins job, connect Jenkins in Integrations.

Pull requests are part of Tracewise Pro.
