---
title: Automated test scripts
category: Tests and automation
order: 12
summary: Generate Playwright, Cypress or Selenium tests and a runnable project.
topics: script, playwright, cypress, selenium, java, python, c#, page objects, data-driven, export project, env
---

# Automated test scripts

Open the **Script** tab. Tracewise turns your steps into an automated test.

## Choose a framework

Use **Framework** at the top of the tab:

| Framework | Language |
| --- | --- |
| Playwright | TypeScript or JavaScript |
| Cypress | JavaScript |
| Selenium | Java (JUnit 5), Python (pytest), C# (NUnit) |

Locators prefer test ids, roles and labels, so scripts keep working after small UI changes.

## Get the code

- **Copy** — copies the test file.
- **Save file** — saves the test file.
- **Export project** — saves a complete project you can run: config, dependencies, `.env.example`, a README and CI files for GitHub Actions, GitLab CI, Bitbucket Pipelines, Jenkins and Azure Pipelines.

## Run an exported Playwright project

```bash
cd my-exported-project
npm install
npx playwright install chromium
cp .env.example .env
npx playwright test
```

## Passwords and secrets

Password fields never appear in scripts. Tracewise replaces them with environment variables such as `TW_PASSWORD`. Put the values in `.env` or in your CI secrets.

## Script options

Set these in [Settings → Scripts & replay](#/settings/script), under **Script output**:

| Option | What it does |
| --- | --- |
| **Page objects** | One class for each page, with the test using the classes |
| **Reuse login state** | Logs in once in a setup file, and other tests start logged in |
| **Data-driven** | Moves typed values into a JSON data file |
| **Test id attributes** | The attributes your app uses for test ids, for example `data-testid` |
| **Naming** | How tests and files are named |

> **Tip:** Click **Pull request** to send the tests to your repository. See [Pull requests and CI](guide:pull-requests).

Cypress, Selenium and page objects are part of Tracewise Pro.
