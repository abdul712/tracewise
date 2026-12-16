# Contributing to Tracewise

Thank you for your help. This page tells you how to send a change.

## Licenses

- The app and the Team server in `server/` use the [GNU AGPL v3.0](LICENSE).
- The plugin SDK in `sdk/` uses the [Apache License 2.0](sdk/LICENSE). Plugins can use any license.

## Contributor License Agreement

You must sign the [Contributor License Agreement](CLA.md) before we can merge your pull request. The agreement lets us ship your change in Tracewise. You keep the copyright in your work.

1. Open your pull request.
2. The **CLA** check comments on the pull request and shows as failing until you sign.
3. Reply on the pull request with exactly this sentence:

   ```
   I have read the CLA Document and I hereby sign the CLA
   ```

4. The check passes within a minute. If it doesn't, comment `recheck`.

You sign one time only. Every commit author in the pull request must sign, so make sure the email on your commits is linked to your GitHub account.

## Set up

1. Install Node.js 22.
2. Run `npm ci`.
3. Run `npm run dev` to start the app with hot reload.

Every feature is in this repository. There is one build.

## How changes reach `main`

Nobody pushes to `main` directly. Every change, including the maintainers', goes through a pull request:

1. Fork the repository and create a branch in your fork.
2. Open a pull request against `main`.
3. CI must pass, the CLA must be signed, and a maintainer must approve the change.
4. A maintainer merges it (squash merge).

## Before you open a pull request

1. Run `npm run typecheck`.
2. Run `npm test`.
3. Run `npm run test:e2e` if you changed the user interface or the recorder, and `npm run test:server` if you changed `server/`.
4. Update the user guides in `docs/guides/` if you changed a label, a screen or a setting.

## Code style

- Use TypeScript, single quotes, no semicolons and a print width of about 200.
- Follow the conventions in [CLAUDE.md](CLAUDE.md) and [docs/architecture.md](docs/architecture.md).
- The feature modules in `src/main/extension/` plug into the core only through the contract in `src/main/features.ts`.

## Report a security problem

Do not open a public issue. Report it privately from the [Security tab](https://github.com/abdul712/tracewise/security) (**Report a vulnerability**), as described in [SECURITY.md](SECURITY.md).
