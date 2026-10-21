---
title: Connect integrations
category: Integrations
order: 20
summary: Connect trackers, test management, repositories, messaging, documentation and observability tools.
topics: integrations, jira, github, gitlab, linear, azure devops, youtrack, clickup, asana, slack, teams, email, smtp, sentry, datadog, new relic, webhooks, notifications
---

# Connect integrations

Go to [Settings → Integrations](#/settings/integrations). Every tool has a card. Use **Search integrations** to find one.

## Connect a tool

1. Click the card.
2. Fill in the fields, for example the site URL and your email.
3. Paste the API token. Tokens are stored in your operating system keychain.
4. Click **Test connection**. The card shows **Connected** when it works.

## What you can connect

| Type | Tools | What they do |
| --- | --- | --- |
| Trackers | Jira (Cloud and Data Center), GitHub, GitLab, Linear, Azure DevOps, YouTrack, ClickUp, Asana | [File defects](guide:defects), find duplicates, sync status |
| Test management | Xray, Zephyr Scale, TestRail, qTest, Testmo, Qase | [Push test cases and runs](guide:test-cases) |
| Repositories and CI | GitHub, GitLab, Bitbucket, Azure Repos, Jenkins | [Pull requests](guide:pull-requests), start jobs |
| Messaging | Slack, Microsoft Teams, email (SMTP) | Notifications and email reports |
| Documentation | Confluence, Notion, SharePoint | [Publish reports](guide:sharing) |
| Observability | Sentry, Datadog, New Relic | Links from a failed step to the backend errors at that time |

## Set the tracker for a project

Go to [Settings → Projects](#/settings/projects). For each project, set the **Default tracker**, the **Project key / repo / team**, the **Issue type** and other defaults. You can also add environments with their URLs.

## Notifications

Go to [Settings → Notifications](#/settings/notifications) to choose which events go to Slack, Teams or email: session ended, defect filed, run finished and fix verified.

Under **Outbound webhooks**, click **Add webhook** to send events to any URL. Add a **Signing secret** to sign each request. See [API, CLI, MCP and plugins](guide:api-cli-mcp).
