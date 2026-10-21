---
title: Assertions
category: Recording
order: 4
summary: Add checks while you record, so generated tests verify the right results.
topics: assert, assertion, verify, expected result
---

# Assertions

An assertion is a check, for example "the confirmation message shows *Thank you for your order!*". Assertions become expected results in test cases, and `expect(...)` lines in scripts.

## Check an element

1. Click **Assert** in the recorder bar, or press [[Ctrl+Shift+A]].
2. Move the pointer over the page. Tracewise outlines the element under the pointer.
3. Click the element.

Tracewise chooses the check from the element:

| Element | Check |
| --- | --- |
| Short text (heading, message, label) | Contains the text |
| Input field | Has the current value |
| Anything else | Is visible |

To cancel without adding a check, press [[Esc]].

## Check the page address

Click **Assert URL** in the recorder bar. Tracewise checks that the page address is the current one.

> **Tip:** Add an assertion at the end of each important flow. Replays and generated tests then fail when the result changes, not only when a page breaks.
