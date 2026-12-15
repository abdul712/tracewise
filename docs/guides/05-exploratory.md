---
title: Exploratory testing
category: Recording
order: 5
summary: Use charters, time boxes, tagged notes and voice notes.
topics: exploratory, charter, time box, notes, problem, question, idea, praise, voice note, story
---

# Exploratory testing

## Start an exploratory session

1. Click **New session**.
2. Select **Exploratory**.
3. Write a **Charter**, for example "Explore checkout with expired cards to discover error handling".
4. Set a **Time box** in minutes. The recorder bar counts down and turns amber when the time is over.
5. Optional: link the session to a Jira story under **Story or test case**. The Jira integration must be connected.

## Take notes while you test

Press [[Ctrl+Shift+N]] and choose a tag:

| Tag | Use it for |
| --- | --- |
| Problem | Something is wrong |
| Question | Something to ask the team |
| Idea | An improvement |
| Praise | Something that works well |

The recorder bar shows a count for each tag. The execution report lists all notes.

## Voice notes

Press [[Ctrl+Shift+V]] to start speaking, and press it again to stop. The note is transcribed on your computer when a speech model is downloaded in [Settings → Voice](#/settings/voice), or with the **Voice transcription** model in [Settings → AI models](#/settings/ai).

To have Tracewise act on what you say instead, see [Voice commands](guide:voice-commands).

> **Note:** Voice notes are part of Tracewise Pro. The first time, your operating system asks for microphone access.

## Custom metadata

In the New session dialog, click **Add field** under **Custom metadata** to save values such as app version, tenant or feature flags. They appear in reports, and defect templates can use them as `{metadata.KEY}`.
