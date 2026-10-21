---
title: Defect templates and report branding
category: Integrations
order: 21
summary: Give every defect the same layout and fields, and brand your reports.
topics: templates, defect template, field mapping, report branding, logo
---

# Defect templates and report branding

Go to [Settings → Templates](#/settings/templates).

## Defect templates

A defect template sets the **Title prefix**, **Labels** and extra fields for defects. Use it when your tracker has required custom fields.

1. Under **Defect templates**, click **New template**.
2. Enter a **Name**, for example "Mobile bug".
3. Optional: set a **Title prefix**, for example `[Mobile]`.
4. Click **Add field** for each tracker field. Enter the tracker **Field** name and the **Value**.
5. Click **Save**.

Values can use placeholders. They are filled from the session:

| Placeholder | Value |
| --- | --- |
| `{session.name}` | The session name |
| `{session.environment}` | The environment name |
| `{session.build}` | The build or version |
| `{severity}` | The defect severity |
| `{tester}` | The person who recorded the session |
| `{metadata.KEY}` | A custom metadata value from the New session dialog |

A template also chooses which sections the defect has (for example, no **Possible cause**) and maps each severity to a tracker priority.

To use a template by default, choose it as the **Defect template** in [Settings → Projects](#/settings/projects).

## Report branding

Under **Report branding and layout**, set the **Logo**, **Company name**, **Report accent colour** and **Footer text**. All exported reports use them.

Templates are part of Tracewise Team.
