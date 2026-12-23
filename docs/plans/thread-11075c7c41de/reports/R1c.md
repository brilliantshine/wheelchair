# R1c — Remediation 1: guide wording and index

## Pre-edit check

At base `05a8659393b8aff992e218553b80a241a3b434d1`, `docs/guide/assistant-and-project-lead.md` line 77 contained the quoted sentence, and `docs/guide/README.md` lines 92 and 96 were the quoted index lines. Starting counts were 179 lines / 27713 bytes and 222 lines / 21935 bytes.

## What changed

- `docs/guide/assistant-and-project-lead.md` line 77 (commit `bc35a8b`): replaced `...when the thread page already has them loaded; the thread page has the rest.` with `...when the thread page already has them loaded. Open the thread page for more of the history it holds; for an imported thread, that page may not include messages from before the import.` The Source line (79) is unchanged.
- `docs/guide/README.md` (commit `73ebf33`): appended ` Includes the quick thread read for busy threads.` to line 92 and ` Includes escalation cards it posts in project chat.` to line 96.

No lines were added or removed. The final byte counts (27821 and 22036) equal the starting counts plus exactly the size of the replaced and appended text. This confirms that nothing else in either file changed.

## Validation

```
$ wc -l docs/guide/assistant-and-project-lead.md docs/guide/README.md
  179 docs/guide/assistant-and-project-lead.md
  222 docs/guide/README.md
  401 total
$ sed -n 77p docs/guide/assistant-and-project-lead.md; sed -n 92p docs/guide/README.md; sed -n 96p docs/guide/README.md
It can report on its project's threads, answer questions from a read-only copy of the project, and, when asked, start or manage threads in that project. It can refresh its copy for recent work. For a busy thread its quick read shows the status, the cards waiting on you and recent messages when the thread page already has them loaded. Open the thread page for more of the history it holds; for an imported thread, that page may not include messages from before the import.
- [What can a project lead do?](assistant-and-project-lead.md#what-can-a-project-lead-do) Includes the quick thread read for busy threads.
- [What will and won't a project lead do on a handed-off thread?](assistant-and-project-lead.md#what-will-and-wont-a-project-lead-do-on-a-handed-off-thread) Includes escalation cards it posts in project chat.
```

Byte check (run at `bc35a8b`): `wc -c` gives 27821 and 22036. The expected values worked out from the base sizes and edit lengths are `27821 22036`.

## Could not do

The check sandbox is a shallow copy with no parent commits, so `git diff` against the base could not run. The byte-count check above was used to confirm the diff size instead.

## Choices

none
