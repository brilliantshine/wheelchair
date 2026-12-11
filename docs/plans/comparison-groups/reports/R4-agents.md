# R4-1 report

Changed `viewer/app/chat-comparisons.js`: `publicRecord` now keeps a per-call `WeakMap` from each source object to its filtered copy, so an object reached twice (the Agents lead session in `row.session` and `row.succession`) stays one shared object. Private keys are still dropped everywhere. No new aliases to stored data: every output object is a fresh copy. The `memo` argument is accepted only when it is a `WeakMap`, so `.map(publicRecord)` (index argument) is safe.

Validation: `npm --prefix viewer test -- test/app-agents.test.js test/app-chat.test.js test/app-chat-wire.test.js test/app-session-history.test.js` -> exit 0, 124 pass, 0 fail (includes "succession positions preserve handoffs, restart attribution and compact projection"). `git diff --check` -> clean. Full suite not run, as instructed. No new test added; the existing failing test covers the alias.

Choices: none
