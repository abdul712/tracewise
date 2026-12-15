---
title: Voice commands
category: Recording
order: 5
summary: Say what to do and Tracewise does it in the page and records the step.
topics: voice, voice command, speech, speak, talk, hands-free, microphone, moonshine, whisper, speech-to-text, voice agent, realtime, phonic, openai realtime, gemini live, typed command
---

# Voice commands

While a session records, you can say what to do instead of clicking. Tracewise does it in the page with real clicks and typing, so it is recorded as a normal step, with locators, screenshots and checks.

Voice commands work in the **Browser** and **Embedded** capture modes. In **Screen** mode you can use the notes, screenshot and mark-fail commands.

## Set up speech-to-text

Go to [Settings → Voice](#/settings/voice) and choose where speech becomes text:

| Option | What it means |
| --- | --- |
| On this computer | An open-source model runs on your computer. It is free, your voice never leaves the computer, and it works offline once downloaded. |
| AI provider (your key) | Uses the **Voice transcription** model in [Settings → AI models](#/settings/ai), for example `whisper-1` or `gpt-4o-transcribe`. |

For **On this computer**, click **Download** next to a model once:

| Model | Best for |
| --- | --- |
| Moonshine Base | English commands. Recommended. |
| Moonshine Tiny | Older computers. |
| Whisper Base | About 100 languages. |
| Whisper Small | More accuracy in many languages, but slower. |

> **Tip:** The first time, your operating system asks for microphone access.

## Give a command

1. While recording, press [[Ctrl+Shift+Space]] or click the voice button in the recorder bar.
2. Say what to do, for example "Type standard user into Username".
3. Press [[Ctrl+Shift+Space]] again. The recorder bar shows what it heard, then the result.

To type a command instead, click the keyboard button in the recorder bar.

You can chain commands with "then": "Type standard user into Username, then click Login, then verify text Products".

## What you can say

| Say | What happens |
| --- | --- |
| Go to saucedemo.com | Opens the address |
| Click Login · Tap the cart link | Clicks the element with that name |
| Click the second Add to cart button | Picks one of several matches |
| Type standard underscore user into Username | Enters text in a field ("underscore" becomes `_`) |
| Set First name to John · Clear the search box | Replaces or clears a field |
| Select Price (low to high) from the sort dropdown | Chooses an option |
| Check Remember me · Uncheck Newsletter | Ticks or clears a checkbox |
| Press Enter · Press Escape | Presses a key |
| Scroll down · Scroll to the footer | Scrolls the page |
| Go back · Refresh the page | Browser history |
| Verify text Products | Records an assertion that the text is on the page |
| Verify the URL contains inventory | Records a URL assertion |
| Verify the checkout button is visible | Records a visibility assertion |
| Problem: the total is wrong | Adds a tagged note (problem, question, idea, praise or note) |
| Mark failed because the cart is empty | Marks the step failed |
| Take a screenshot · Pause recording · Resume | Recorder controls |

Name elements the way they appear on screen: button text, link text, field labels or placeholders. Add "button", "link", "field", "checkbox" or "dropdown" when two different kinds of element have the same name.

When a check does not hold, for example the text is not on the page, Tracewise records a failed assertion step so it appears in the report.

## Voice agent

> **Note:** The voice agent is part of Tracewise Pro.

With the voice agent, you can say what you want in your own words, for example "log in as the standard user and add two items to the cart". An AI model reads the page and works out the steps, and each step is recorded as usual.

1. Choose a model for **Voice agent** in [Settings → AI models](#/settings/ai). A fast model works well.
2. In [Settings → Voice](#/settings/voice), turn on **Understand free-form requests**.

Built-in commands always run directly. Only requests they do not understand go to the model. Page text sent to the model goes through your redaction rules first.

## Hands-free

> **Note:** Hands-free is part of Tracewise Pro.

Turn on **Listen continuously** in [Settings → Voice](#/settings/voice). Press the voice button once, then keep talking: each phrase runs after a short pause. Press the button again to stop listening.

## Realtime voice (speech-to-speech)

> **Note:** Realtime voice is part of Tracewise Pro. You pay the service directly with your own API key.

Realtime voice streams your speech to a speech-to-speech model, which acts in the page through the same commands and can answer out loud.

1. Add the service's API key in [Settings → Integrations](#/settings/integrations), under **Realtime voice**: OpenAI Realtime, Gemini Live or Phonic.
2. In [Settings → Voice](#/settings/voice), turn on **Use realtime voice**, pick the service and model, and click **Test**.
3. While recording, press the voice button to start the conversation and press it again to end it.

## If a command does not work

- **Did not understand**: rephrase with one of the patterns above, or turn on the voice agent.
- **Could not find "…"**: use the exact visible text, or add the element kind ("the Login button").
- **Download the … model first**: open [Settings → Voice](#/settings/voice) and click **Download**.
- **Microphone not available**: allow microphone access for Tracewise in your operating system's privacy settings.

See also [Recorder bar](guide:recorder-bar) and [Keyboard shortcuts](guide:keyboard-shortcuts).
