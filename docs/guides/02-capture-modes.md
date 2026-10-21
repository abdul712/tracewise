---
title: Capture modes
category: Recording
order: 2
summary: Choose between a real browser, the embedded window and whole-screen recording.
topics: capture mode, browser, embedded, screen mode, permissions, chrome, edge
---

# Capture modes

Choose a mode in the **New session** dialog under **Capture mode**. To change the default, go to [Settings → Capture](#/settings/capture).

| Mode | Use it for | Detail captured |
| --- | --- | --- |
| **Browser** | Web apps (default) | Steps with stable locators, screenshots, console, network, HAR, Playwright trace, video |
| **Embedded** | Quick checks without a separate browser | The same as Browser, inside a Tracewise window |
| **Screen** | Desktop apps, mobile mirroring, anything outside a browser | Screenshots, clicks and typing, step names read from the screen (OCR), video |

## Browser mode

Tracewise opens the Chrome or Edge that is installed on your computer, so fonts, codecs and company policies match what real users have. To pick the browser, use the **Browser** field in the New session dialog.

To keep a login between sessions (useful for single sign-on), set a **Browser profile** folder in [Settings → Capture](#/settings/capture).

## Embedded mode

The page opens in a window inside Tracewise. Use it for short checks when you do not want a separate browser.

## Screen mode

Screen mode records the whole primary screen. When you click, Tracewise reads the text under the pointer, so steps read like `Click "Save"`.

On macOS, give Tracewise two permissions the first time:

1. Open **System Settings → Privacy & Security → Screen Recording** and turn on Tracewise.
2. Open **Privacy & Security → Accessibility** and turn on Tracewise.
3. Restart Tracewise.

> **Note:** Screen mode records keystrokes as "Type …" steps. To record "Type text" without the characters, turn off **Record keystrokes in screen mode** in Settings → Capture.

> **Important:** Screen-mode sessions cannot be replayed or turned into automated scripts, because they contain screen positions, not page elements.

Screen mode is part of Tracewise Pro.
