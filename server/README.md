# Tracewise Team server

A small, self-hosted service that the desktop app connects to for team features. It is free and open source, like the app:

- Workspaces, members and roles (tester, lead, admin), with email invites.
- Email and password accounts, plus single sign-on through OIDC or SAML.
- Shared configuration: projects, defect templates, report branding, prompts, masking rules and role permissions.
- Session sharing with a public viewer and debrief comments on steps.
- A guest reporting portal at `/guest/<workspace>` (no install, no account).
- The audit log collected from every signed-in app.
- An on-premises update mirror at `/updates/`.

It is one Node.js process with an embedded SQLite database. It needs Node 22.13 or later.

## Run

```bash
cd server
npm install
JWT_SECRET=$(openssl rand -hex 32) PUBLIC_URL=https://tracewise.acme.com npm start
```

Or with Docker:

```bash
docker build -t tracewise-server server
docker run -p 8787:8787 -v tracewise-data:/data \
  -e JWT_SECRET=… -e PUBLIC_URL=https://tracewise.acme.com tracewise-server
```

Put it behind HTTPS (a reverse proxy or a load balancer). The first person to create an account in the app makes the workspace and becomes its admin. After that, people join with invites. To allow more workspaces on one server, set `ALLOW_SIGNUP=true`.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port (default 8787) |
| `PUBLIC_URL` | External URL. It is used in share links, invites and SSO callbacks |
| `JWT_SECRET` | Required in production: a long random value (`openssl rand -hex 32`). It signs session tokens. Without it a random secret is used and everyone is signed out on restart |
| `TRUST_PROXY` | `true` when the server runs behind a reverse proxy, so rate limits use `X-Forwarded-For` |
| `DATABASE_PATH` | SQLite file (default `./data/tracewise.db`) |
| `ALLOW_SIGNUP` | `true` lets new users create more workspaces |
| `UPDATES_DIR` | Folder served at `/updates/`, for the enterprise update mirror |

## Single sign-on

An admin configures SSO once with the API:

```bash
# OIDC (Okta, Entra ID, Google Workspace, Auth0, Keycloak…)
curl -X PUT $PUBLIC_URL/api/workspace/sso -H "Authorization: Bearer <admin token from the app>" \
  -H 'content-type: application/json' \
  -d '{"type":"oidc","issuer":"https://login.microsoftonline.com/<tenant>/v2.0","clientId":"…","clientSecret":"…"}'

# SAML
curl -X PUT $PUBLIC_URL/api/workspace/sso … -d '{"type":"saml","entryPoint":"https://idp/sso","idpCert":"MIIC…"}'
```

Register these values with your identity provider:

- **OIDC redirect URI:** `<PUBLIC_URL>/api/auth/oidc/callback`
- **SAML ACS URL:** `<PUBLIC_URL>/api/auth/saml/acs`

People then choose **Settings → Team → Sign in with SSO** in the app. The browser returns to the app through a `tracewise://auth` link. The server provisions users on first sign-in with the tester role, and it only redirects tokens back to the app.

## Update mirror

Copy the release files (`latest.yml`, installers, and an optional `min-version.json`) into `UPDATES_DIR`. Then set the update server URL in the app (**Settings → Enterprise**), or set it for everyone with the `updateServerUrl` policy key.

## Test

```bash
npm test
```
