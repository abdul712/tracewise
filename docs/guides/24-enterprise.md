---
title: Enterprise administration
category: Administration
order: 24
summary: Admin policy, proxy and certificates, audit log, retention and on-premises updates.
topics: enterprise, policy, proxy, certificates, audit log, retention, updates, update server, offline
---

# Enterprise administration

Go to [Settings → Enterprise](#/settings/enterprise).

## Admin policy

IT can lock settings for everyone on a computer with a `policy.json` file:

| Platform | Path |
| --- | --- |
| Windows | `C:\ProgramData\Tracewise\policy.json` |
| macOS | `/Library/Application Support/Tracewise/policy.json` |
| Linux | `/etc/tracewise/policy.json` |

Example:

```json
{
  "localOnly": true,
  "allowedProviders": ["ollama", "azure"],
  "proxy": "http://proxy.example.com:8080",
  "retentionDays": 30,
  "teamServerUrl": "https://tracewise.example.com"
}
```

When a policy is found, Settings shows **Policy active**, and locked settings show **Locked by policy**. Restart Tracewise after you change the file.

## Network

Under **Network**, set the **Proxy** and the **Bypass list**, and add your company CA certificates. AI calls, integrations and updates use them.

## Audit log

The **Audit log** lists who did what: sessions, exports, shares, defects and settings changes. Click **Export CSV** to save it. With a team server, entries also go to the server.

## Data retention

Set **Delete sessions after** a number of days. Old sessions, screenshots and videos are securely deleted.

## Updates

| Setting | Use |
| --- | --- |
| **Update server** | Your own update mirror, for computers without internet access to the public server |
| **Offline update package** | Click **Install from file** to install an update file you received |
| **Release channel** | Stable or beta (in [Settings → Updates & about](#/settings/about)) |

The admin policy, audit log and on-premises updates are part of Tracewise Enterprise.
