---
title: The session workspace
category: Reviewing
order: 6
summary: Read, edit and annotate the steps of a recorded session.
topics: session, steps, annotate, rename, edit step, mark passed, mark failed, debrief, comments
---

# The session workspace

Open a session from **Home** or **Sessions**. The workspace has a list of steps on the left and the selected step on the right.

## Move between steps

- Click a step in the list.
- Or press [[↓]] for the next step and [[↑]] for the previous step.
- Type in **Filter** to show only matching steps.

Each step shows its screenshot, the action, the element, the value entered, the locators and the console and network events that it caused.

## Correct a step

| To do this | Do this |
| --- | --- |
| Change the text of a step | Edit **Description** |
| Change the value entered | Edit **Value** |
| Override the result | Click **Mark passed** or **Mark failed** |
| Delete a step that is not needed | Click **Remove** |
| Clean up all step names | Click **Refine with AI** (needs an AI model) |

Changes update the test cases, the script and the report at once.

## Annotate a screenshot

1. Select the step.
2. Click **Annotate**.
3. Choose a tool: arrow, box, blur, text or numbered callout.
4. Click **Save**.

> **Tip:** Use **blur** to hide personal data before you share a screenshot. To hide data automatically, set masking rules in [Privacy and masking](guide:privacy).

## Check a screenshot with AI

Click **Check screenshot with AI** to ask a vision model to look for layout and content problems on that screen.

## Draft a defect from a step

Click **Draft defect from this step**. The defect composer opens with that step marked as the failure. See [Draft and file defects](guide:defects).

## Debrief comments

When you work in a team workspace, use **Debrief comments** to discuss a step with others. See [Team workspace](guide:team).

## Rename or delete a session

- To rename, click the session name at the top.
- To delete, open **More actions** (the **⋯** button) and click **Delete session**.
