---
title: Troubleshooting and FAQ
category: Help
order: 27
summary: Solutions for common problems with browsers, screen mode, video, AI and integrations.
topics: troubleshooting, faq, problems, errors, browser not found, permissions, feedback, diagnostics
---

# Troubleshooting and FAQ

## The browser does not open

- Make sure Google Chrome or Microsoft Edge is installed.
- In the New session dialog, choose the other **Browser**.
- If you use a **Browser profile**, close other Chrome windows that use the same profile.

## The page stops loading or the session does not start

- Check the **Start URL**. It must start with `https://` or `http://`.
- If your company uses a proxy, set it in [Settings → Enterprise](#/settings/enterprise), under **Network**.

## Screen mode records nothing

Give Tracewise **Screen Recording** and **Accessibility** permission, and then restart it. See [Capture modes](guide:capture-modes).

## There is no video

- Video needs Tracewise Pro.
- The first video downloads an encoder. Check your internet connection or proxy.
- For a full video, turn on **Record the whole session as video** in [Settings → Capture](#/settings/capture).

## Too many steps fail

Your app may log errors that are not real problems.

1. Open the **Console & network** tab to see what failed.
2. Add the message text to **Ignore console messages**, or turn off **Fail on console errors**, in [Settings → Capture](#/settings/capture).
3. Errors from third-party sites (analytics, ads) are already warnings only.

## A replay fails, but the app works

- Turn on **Show browser** in the Replay tab and watch the run.
- Enter values under **Secrets for password fields** if the flow logs in.
- Try more **Attempts**. If the result is **Flaky**, the app may need more time; increase **Step timeout** in [Settings → Scripts & replay](#/settings/script).
- Ask your developers to add `data-testid` attributes to important elements.

## AI features do nothing

- Check that a provider shows **Connected** in [Settings → AI models](#/settings/ai).
- Check that the task has a model under **Model for each task**.
- Check the **Monthly budget**. When the budget is spent, AI calls stop until next month.
- With **Local-only mode** on, only Ollama and LM Studio are used.

## An integration fails

Open the card in [Settings → Integrations](#/settings/integrations) and click **Test connection**. The error tells you what to fix. Most problems are an expired token or a token without the needed permissions.

## Send feedback

Go to [Settings → Updates & about](#/settings/about), under **Send feedback**. Turn on **Include diagnostics** to attach logs and system details. Personal data is removed first.

## FAQ

**Do I need a browser extension?**
No. Tracewise drives Chrome or Edge directly.

**Does my app need changes?**
No. `data-testid` attributes make scripts more stable, but they are optional.

**Where is my data?**
On your computer, encrypted. Nothing leaves it unless you share, file, upload or use a cloud AI model.

**Can I use it offline?**
Yes, without cloud AI and integrations. A paid license needs a check online every 7 days.
