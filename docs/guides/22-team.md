---
title: Team workspace
category: Team
order: 22
summary: Connect to a team server, invite people, share configuration and review sessions together.
topics: team, team server, sign in, sso, invite, roles, shared configuration, debrief, guest portal
---

# Team workspace

A team workspace lets testers share sessions, settings, prompts and templates. It uses a Tracewise team server that your company hosts.

## Sign in

1. Go to [Settings → Team](#/settings/team).
2. Enter the **Server URL**, for example `https://tracewise.example.com`.
3. Sign in with **Email** and **Password**, or with single sign-on. For single sign-on, enter the **Workspace for SSO** and your browser opens the company login page.
4. To join an existing workspace, enter the **Or invite code** that you got.

## Invite people

Admins see **Members and roles**. Enter the **Invite email**, choose the **Invite role** and click **Invite**.

| Role | Can do |
| --- | --- |
| Tester | Record, share and comment |
| Lead | Everything a tester can do, plus push shared configuration |
| Admin | Everything, plus invites, member roles, SSO and the audit log |

## Shared configuration

Under **Shared configuration**:

- **Push to team** — sends your projects, prompts, templates and capture settings to the workspace. Leads and admins only.
- **Pull from team** — gets the shared configuration. Your API keys and tokens are never shared.

## Review sessions together

- Share a session with a link. See [Share sessions](guide:sharing).
- Add **Debrief comments** on steps. Everyone in the workspace sees them in the session.

## Guest reporting portal

The team server has a guest portal where people outside QA (for example support staff) report problems with screenshots. Reports show on the **Defects** screen under **Guest reporting portal**. A tester checks each report and turns it into a defect.

> **Note:** The team server comes with Tracewise Team. Your IT team runs it with Docker. Team workspaces are part of Tracewise Team, and single sign-on is part of Enterprise.
