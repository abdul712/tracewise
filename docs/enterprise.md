# Enterprise deployment

## Installers

| File | Use |
| --- | --- |
| `Tracewise-Setup-<v>.exe` | Per-user NSIS installer. It needs no admin rights |
| `Tracewise-<v>.msi` | Machine-wide install through Intune or Group Policy |
| `Tracewise-Portable-<v>.exe` | Runs without installing, for locked-down machines |

Builds are signed (Azure Trusted Signing or a code-signing certificate). The secrets are listed in `.github/workflows/release.yml`.

## Admin policy file

IT can lock settings for everyone on a machine with a JSON file:

| Platform | Path |
| --- | --- |
| Windows | `C:\ProgramData\Tracewise\policy.json` |
| macOS | `/Library/Application Support/Tracewise/policy.json` |
| Linux | `/etc/tracewise/policy.json` |

```json
{
  "localOnly": true,
  "allowedProviders": ["ollama", "azure"],
  "analytics": false,
  "crashReports": false,
  "updateServerUrl": "https://updates.acme.com/tracewise",
  "updateChannel": "stable",
  "proxy": "http://proxy.acme.com:8080",
  "retentionDays": 30,
  "disableExport": false,
  "teamServerUrl": "https://tracewise.acme.com",
  "allowedTrackers": ["jira"]
}
```

Every key is optional, and a present key locks the matching setting. Settings shows a lock icon next to locked values. Tracewise reads the file at launch.

## Network

- **Settings → Enterprise → Proxy** routes AI, tracker, update and team server traffic, and the recorded browsers, through a proxy.
- **Extra CA certificates** trust TLS-inspection or internal certificate authorities (PEM files).

## Updates

- `electron-updater` checks GitHub Releases, or the configured mirror, at launch and every 4 hours.
- **Staged rollout:** set `stagingPercentage` in `latest.yml` (10, then 50, then 100). Set it to 0 to pause a rollout.
- **Minimum version:** publish `min-version.json` next to the update files, for example `{"minimum": "0.3.0", "message": "…"}`. Older builds show a blocking banner until they update.
- **Offline networks:** use **Settings → Enterprise → Install from file** with a signed installer that IT copies in.

## Data

- Sessions, screenshots, video and logs are encrypted at rest, with a key held in the OS keychain.
- **Retention:** sessions older than N days are securely deleted (overwritten, then removed).
- **Audit log:** exports, filings, shares, logins and settings changes are recorded locally. When signed in, entries are also sent to the team server. You can export the log as CSV.

## Single sign-on and roles

SSO and roles need the Team server, which is free and open source ([`server/README.md`](../server/README.md)).
