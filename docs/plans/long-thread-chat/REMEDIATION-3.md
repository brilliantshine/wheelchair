# Verification 3 remediation

Checked commit `091634e232af73f647ab009d0e8e2b6d18896e44`. The five earlier gaps and both Check Once Built rows passed.

## Verifier gaps

GAP: Older assistant notice retry — A notice-only older-page request that returns HTTP 503 silently restores “Load older messages” with no error detail. A second click recovered the missing source link in Chromium and Firefox. [Source](viewer/pages/thread.js:3822) · [Reproduction log](/tmp/wc-1000/e3d86b6bdfc5/wc-scratch-BzQaeY/notice-retry.log)

GAP: Complete kept transcript records — Rare path: When a kept transcript ends with valid JSON but lacks the final newline, the hub renders that record on cold load and retains it on the next unchanged poll. The machine’s proven range excludes it. The hub showed the same behavior at the comparison commit. [Source](viewer/app/chat.js:98) · [Reproduction log](/tmp/wc-1000/e3d86b6bdfc5/wc-scratch-BzQaeY/cold-complete.log)

The complete-record issue is fixed here because the approved plan explicitly requires complete kept records on the new path. The older notice retry is also required by the approved loading-error behavior.

## Tasks

### R3-1 — Surface failures when explicitly loading earlier notices

GPT sub-lead owns `viewer/pages/thread.js` and the browser regression in `viewer/test/app-assistant.spec.js`. A 503 rolls back the requested notice limit, shows a retry button and retains the error detail. The next successful request shows the missing notice and its source link. Discovery errors during background polls still retry automatically.

### R3-2 — Use the proved complete-record boundary for cold reads

GPT sub-lead owns `viewer/app/chat.js` and the API regression in `viewer/test/app-chat.test.js`. Incremental adapters opt into the complete-record machine route on cold load and full fallback. Valid JSON without a final newline stays outside a proven chat read and its unchanged result. The parameter-free machine and hub APIs retain their response contracts.

## Validation

The expanded Node run, including transcript tails, durable sent work, encoding and cold complete-record coverage, passed 100 tests. `git diff --check` exposed pasted trailing whitespace in worker reports from the build, which was removed without altering the output content.
The approved API command passed 87 tests, and the focused notice browser run passed six Chromium and Firefox cases. Both browsers displayed the retry detail after HTTP 503 and recovered the source link on the next click.
The specified browser suites passed 93 tests after both fixes, including the prior remediation cases and both Check Once Built rows. The expanded Node run passed 100 tests. The comparison-range whitespace check is clean.
