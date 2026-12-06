---
name: explain-push
description: Explain a push as a visual page Aref can learn from. Use right after you push commits to this repo, and whenever Aref asks to explain, visualize or walk through a push, commit, merge or change (also /explain-push, optionally with a commit, range or branch).
---

# Explain a push

Aref is learning this codebase. After each push, make one page that shows what changed, why, and how it works, so he can explain it back. You only understand a change if you can explain it step by step, so the page ends with questions that test that.

## 1. Pick the change

- If a commit, range or branch was given, use that.
- Otherwise use what you just pushed: the commits between the old and new tip of the branch (for a merge, the merged branch's own commits).
- Read the whole diff (`git show` / `git diff`) and enough of the surrounding code to know what each changed function does and who calls it. Read the commit messages: they often hold the measured numbers and the reason.

## 2. Build the page

One self-contained HTML file (inline CSS and JS, no outside requests except Google Fonts), readable on a phone. In this order:

1. **Title and point.** The title says what changed in plain words. Under it, one or two sentences: what happened before, what happens now, and why it matters.
2. **The picture.** One large diagram of the mechanism, not of the files. Draw the real thing: pixels to scale for drawing code, a timeline for timing changes, boxes and arrows for data flow, the screen for UI changes. If the change has states (first run, normal case, edge case), add step buttons that move the diagram between them. Show the key number (bytes, ms, items) changing with each step.
3. **Before and after.** The path the data or call takes, as a row of stations for each, with the new stations highlighted.
4. **The code, a chunk at a time.** Each changed piece of code beside a plain-English note on what it does and why. Group by meaning, not by file order. Show removed lines in red and added lines in green.
5. **Words worth knowing.** Three to five terms from the change (with the field's real name, such as "dirty rectangle" or "debounce"), each in one or two sentences.
6. **Explain it back.** Four or five questions in `<details>`, answers hidden. Ask why each part is there, what breaks without it, and what happens in the edge cases. Use the real variable names.

Rules:

- Plain words. Define jargon the first time. Short sentences.
- Every number comes from the diff, the commit message, the logs, or is computed from them. Mark example values as examples in one small line.
- Don't explain what didn't change.
- Escape `<`, `>` and `&` in code shown on the page.
- Never put secrets, tokens or keys on the page.

## 3. Deliver it

- If you have a tool that publishes claude.ai artifacts (such as `publish_files` or `publish_version`), publish the page with a short title (for example "ETA Bar 1.34.1 explained") and give Aref the link.
- Otherwise save it to `~/push-explainers/<repo>-<yyyy-mm-dd>-<short-sha>.html` (outside the repo, so nothing gets committed) and give him the path.
- In chat, add three lines: what changed, the one thing to understand, and the first question to try.
