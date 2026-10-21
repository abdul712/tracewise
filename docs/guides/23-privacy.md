---
title: Privacy and masking
category: Administration
order: 23
summary: Hide sensitive data in screenshots and text, and control what leaves your computer.
topics: privacy, masking, redaction, passwords, domains, allowlist, encryption, analytics, crash reports
---

# Privacy and masking

Tracewise keeps your data on your computer. Nothing is uploaded unless you share it, file it or use a cloud AI model.

## What is protected by default

- Password fields are never recorded in plain text, and they are blacked out in screenshots.
- Elements with `data-private` or `data-tracewise-mask` are blacked out in screenshots.
- Card numbers are removed from text before AI calls, exports and uploads.
- Sessions, screenshots and videos are encrypted on disk. API keys are in your operating system keychain.

## Add masking rules

Go to [Settings → Privacy & masking](#/settings/privacy). Under **Masking rules**, add a rule and choose the **Rule type**:

| Rule type | Example | Effect |
| --- | --- | --- |
| CSS selector | `.customer-email, #ssn` | Blacked out in every screenshot |
| Regular expression | `\bACC-\d{8}\b` | Removed from text before AI calls, exports and uploads |

> **Tip:** Ask your developers to add `data-private` to fields with personal data. Then no rule is needed.

## Record only some domains

In [Settings → Projects](#/settings/projects), set **Record only these domains** for a project. Tracewise then ignores actions on other sites, for example a payment provider page.

You can also click **Pause** in the recorder bar before you enter sensitive data.

## Telemetry

Under **Data**, **Crash reports** and **Anonymous usage analytics** are off until you turn them on.

## Delete old data

To delete sessions after a number of days, use **Data retention** in [Settings → Enterprise](#/settings/enterprise). Deleted files are overwritten before removal.
