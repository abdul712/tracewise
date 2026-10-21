# Contributing to Tracewise

Thank you for your help. This page tells you how to send a change.

## Licenses

- The app in this repository is the Tracewise Community edition. Its license is the [GNU AGPL v3.0](LICENSE).
- The plugin SDK in `sdk/` uses the [Apache License 2.0](sdk/LICENSE). Plugins can use any license.
- Tracewise Pro, Team and Enterprise are commercial editions. They are built from this repository plus a private package. That package is not in this repository.

## Contributor License Agreement

You must sign the [Contributor License Agreement](CLA.md) before we can merge your pull request. The agreement lets us ship your change in the Community edition and in the commercial editions. You keep the copyright in your work.

1. Open your pull request.
2. The CLA check adds a comment to the pull request.
3. Reply with the sentence that the comment gives.

You sign one time only.

## Set up

1. Install Node.js 22.
2. Run `npm ci`.
3. Run `npm run dev` to start the app with hot reload.

The public repository builds the Community edition. Paid features show a "See plans" message in that build.

## Before you open a pull request

1. Run `npm run typecheck`.
2. Run `npm test`.
3. Run `npm run test:community` if you changed the user interface or the recorder.
4. Update the user guides in `docs/guides/` if you changed a label, a screen or a setting.

## Code style

- Use TypeScript, single quotes, no semicolons and a print width of about 200.
- Follow the conventions in [CLAUDE.md](CLAUDE.md) and [docs/architecture.md](docs/architecture.md).
- Do not import paid code into `src/`. Core code reaches paid features only through `src/main/pro.ts`.

## Report a security problem

Do not open a public issue. Send an email to security@tracewise.app.
