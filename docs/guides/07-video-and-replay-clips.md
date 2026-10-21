---
title: Video and instant replay
category: Reviewing
order: 7
summary: Watch the session video in sync with steps, console and network events.
topics: video, instant replay, clip, timeline, ffmpeg
---

# Video and instant replay

Open the **Video** tab of a session.

## Two kinds of video

| Kind | When it is made |
| --- | --- |
| **Instant-replay clip** | Automatically when a step fails, or when you press [[Ctrl+Shift+R]]. It contains the last minutes before that moment. |
| **Full session video** | When **Record the whole session as video** is on in [Settings → Capture](#/settings/capture). |

Set the clip length with **Instant replay length** in the same section.

## Use the timeline

The timeline under the video shows steps, failures and network errors as markers. Click a marker to jump to that moment. As the video plays, the matching step is highlighted.

## Save or attach a video

- Click **Save video** to save the WebM file.
- To attach a clip to a defect, select it in the defect composer. See [Draft and file defects](guide:defects).

> **Note:** The first time you record video, Tracewise downloads a small video encoder (ffmpeg). This needs an internet connection once.

Video and instant replay are part of Tracewise Pro.
