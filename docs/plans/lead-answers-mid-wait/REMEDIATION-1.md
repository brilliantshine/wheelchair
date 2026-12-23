# Remediation 1 — verification attempt 1

Verifier: wc-916193a68604-verifier (gemini-4-neon), checked commit 950bfc7f75e13e2e0410cf95f6a69fbfd1dc6604. Comparison commit and picker base 81a833a132d2c35536c8706d3dbfa91048f5f7ef.

## Gaps (verbatim)

GAP: Spec 5 — Whitespace-only assistant text closes open steer items without any visible reply — reply-due.js checks `!text` instead of trimming (`!text.trim()` / `!normalize(text)`), and native.js forwards raw `text` without trimming; an assistant frame containing only whitespace (such as `"\n\n"` before a `tool_use`, which hub.js trims to empty and does not render in chat) clears all open steer items (`!item.reply`) and silences the safety-net reminder.

Judgement: normal use (Claude can emit whitespace-only text blocks before a tool call), must-fix. 0 rare paths.

## Tasks

### T6 — whitespace-only text must not close a steer reminder
- Objective: `machine/lib/native/reply-due.js` `text()` ignores text whose whitespace-normalised form is empty, so only visible text closes items (Spec 5 (b)).
- Ownership: `machine/lib/native/reply-due.js`, `machine/test/native-runner.test.js`, `reports/T6.md`.
- Lane: light, provider gpt (the builder's provider).
- Validation: `node --test machine/test/native-runner.test.js`; new case: `"\n\n"` and `"   "` after a steer leave reminder (b) on the next call; non-blank text still closes it.
- Cause note first, in the commit body after `Cause:` and in the report's Cause section.
- Not re-run on the retry verifier: the 3 nested-bwrap failures in native-runner.test.js were the sandbox (ENOSPC on namespaces), not this change.
