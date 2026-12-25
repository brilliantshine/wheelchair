# Thread rounds: initial mapping — incomplete

Checked against `4db03142fec2e0164a9a6aae1ff7a3336c2991d6`. This report is not yet sufficient to plan the feature; see Not checked. The source-level flow and its checked scope are in [thread rounds runtime](../../maps/thread-rounds-runtime.md).

```text
merged Done -> new request -> consent -> new checkout and plan -> build -> new Done -> merge
                   |              |              |
                old PR          old branch      old slug / cards still selected
```

## Hard blockers

- Consent refuses an in-place fix when all current completion PRs are merged (`viewer/app/follow-through-consent.js:84`, `:105`); lead rules currently require an affirmative follow-up decision and a dependent stub after merge (`protocol/app/lead.md:1042`, `:1053`). The consent action vocabulary and bound follow-up operation describe a new thread (`protocol/app/cards-lead.md:71`, `:94`). A same-thread choice needs an explicit action and durable authorization, not reuse of the old in-place fix consent. Extend `viewer/test/app-follow-through-consent.test.js` and `viewer/test/app-follow-through-restart.test.js`.
- The machine git broker has no branch-switch or reset operation (`machine/service.js:7309`); a new lead checkout normally creates a branch off the fetched default (`machine/service.js:1836`), but the existing lead owns a saved checkout and branch (`viewer/app/sessions.js:493`). Branch validation only accepts the ID-only or named-ID form (`machine/lib/thread-branch.js:24`), and Done admission checks the saved branch against the PR (`viewer/app/pr-gate.js:19`). Extend `machine/test/thread-branch.test.js`, `machine/test/service.test.js`, `viewer/test/branch-name.test.js` and `viewer/test/app-done-gate.test.js`.
- The slug is saved only once, discovery skips an assigned slug and refuses ambiguity, and native documents pin the assignment (`viewer/app/views.js:69`, `:105`, `:134`; `machine/lib/native/documents.js:43`, `:51`). Two new plan directories relative to the merge base produce no discovery; if round one has reached that base, one new directory can be found only after the old assignment is changed. Plan reads and document links use the saved slug (`viewer/app/planning.js:122`; `viewer/app/documents.js:59`, `:72`). Extend `viewer/test/app-remote-plan.test.js`, `viewer/test/app-planning-remote-single.test.js`, `machine/test/plan-files.test.js` and native document tests.
- Offers are limited using the entire card history (`viewer/app/cards.js:519`); a prior accepted offer can reject a new planning offer. An existing Done also blocks build-handoff admission (`viewer/app/cards.js:220`, `:233`). Extend `viewer/test/app-hub.test.js` and `viewer/test/app-planning-approval.test.js`.

## User-facing misdirection

- Status selects active post-verification or newer progress first, then merged and Done before any plan status (`viewer/app/status.js:87`). Round-two planning or review with no newer progress can therefore show Merged. List, board, agents and package views use that resolver (`viewer/app/views.js:57`, `viewer/app/boards.js:62`, `viewer/app/agents.js:214`, `viewer/app/packages.js:89`). Extend `viewer/test/app-status.test.js` and `viewer/test/app-thread-list.test.js`.
- Chat hides idea cards if any approval ever started building (`viewer/app/chat.js:400`); round-two idea visibility needs a current-round boundary. Restart supplies the saved slug and all non-replaced cards, and succession includes that slug and stage (`viewer/app/threads.js:380`, `:397`; `viewer/app/succession.js:435`). Extend `viewer/test/app-hub.test.js` and `viewer/test/app-handoff-restart.test.js`.
- Export refuses a non-package thread with any merged card (`viewer/app/handoff.js:365`), so later active work would still be ineligible. Its file contains one slug, branch, stage and PR (`viewer/app/handoff.js:130`), and import checks the saved branch (`viewer/app/handoff-import.js:37`). Extend `viewer/test/app-handoff.test.js` and `viewer/test/app-handoff-import.test.js`.
- The merged card offers Archive and Keep it (`viewer/pages/thread.js:5663`); the guide currently directs a merged Check fix to a new follow-up (`docs/guide/review-and-verification.md:55`). The lead's related-vs-unrelated recommendation needs to be added alongside its existing follow-up consent rules (`protocol/app/lead.md:79`, `:1053`); both choices need the user's approval.

## What already works

- Completion snapshots and historical merge evidence distinguish completions (`viewer/app/completion-merges.js:76`, `:99`). A later Done becomes current when accepted (`viewer/app/cards.js:137`), although the intervening period needs its own boundary. Extend `viewer/test/app-merged.test.js`.
- Package completion detects reopened work from newer progress and post-verification (`viewer/app/package-completion.js:42`, `:68`). This is a useful existing behavior, but it does not make all thread status consumers round-aware. Extend `viewer/test/app-packages.test.js`.

## Existing maps

The supplied historical maps have covered-file differences against the supplied fetched origin/main commit; their untouched historical text must not be assumed current. The new runtime map covers only the source named in its header.

## Branches and preservation

Fresh session creation fetches origin and creates a no-track branch at the chosen base; a worker instead gets a separately numbered `wc-<thread>-w<n>` branch, with its base passed as the thread branch (`machine/service.js:1780`, `:1835`; `viewer/app/sessions.js:4863`). A sub-lead shares the lead checkout (`protocol/app/sub-lead.md:1`; `viewer/app/sessions.js:1046`). The ordinary git broker authenticates the session and runs push arguments in its recorded checkout; the operation itself does not enforce a per-round ref (`machine/service.js:7309`, `:7316`, `:7334`). The PR gate enforces the thread's saved head branch (`viewer/app/pr-gate.js:19`).

Reusing a branch name does not make its existing checkout start at the latest default tip. After an ordinary merge it can be brought forward by merging the default branch, but that is not a fresh branch. After squash or rebase, the original PR commits are not necessarily ancestors of the default tip: continuing on the old tip can make old changes or commits appear in the next PR, and a reset or replacement must preserve unpushed work. If the remote branch was deleted after auto-merge, a push can recreate it (`viewer/app/auto-merge.js:100`); the local branch and checkout remain. Multiple PRs sharing a head name are not a unique completion identifier: the dependent-stub search asks for any merged PR by that name (`viewer/app/threads.js:1606`, `:1620`).

A distinct name ending in the thread ID fits the existing branch grammar, but `identity` maps every such name to the same ID-only checkout identity (`machine/lib/thread-branch.js:24`, `:31`; `machine/service.js:1793`). Existing records, session branch fields, PR gate and native plan checkout pin must change coherently. The hub's name-settlement operation renames the existing branch at its current commit and refuses published names; it does not make a new branch off default (`machine/lib/branch-rename.js:68`, `:79`, `:89`). Handoff's `set-branch` moves an unchecked-out local ref only when its existing tip is an ancestor; its checkout path fast-forwards and requires a clean checkout already on that branch (`machine/service.js:7883`, `:7893`). Restart reuses the saved checkout (`viewer/app/threads.js:689`); neither operation is an established round transition.

Archive commits dirty work as WIP before removing a clean worktree, preserves the local branch, and keeps the checkout if a rebase is in progress or preservation fails (`machine/service.js:5928`, `:5966`, `:5977`, `:5996`). A transition must likewise account for dirty and unpushed commits, not discard them. Tests: `machine/test/thread-branch.test.js`, `machine/test/char-service-branches.test.js`, `machine/test/service-confirmed-archive.test.js`, `viewer/test/branch-name.test.js`, `viewer/test/app-handoff-ops.test.js`.

## Not checked

This is an incomplete first pass. Not traced: full merge sweep and marker behavior; PR reuse after squash/rebase and multiple PRs for one branch; push authorization and branch deletion races; worker/sub-lead branch derivation; remote plan discovery and comparison runtime; all approval, check, post-verification, mockup, review and deferred gates; exact next-round consent record design; ended-lead messaging and compaction; archive/WIP preservation; multi-repo, target PR and dependent stub behavior; complete handoff and package flows; all relevant protocol and guide rules; precise tests for those areas. Existing historical maps were not individually refreshed and their complete file lists, including brace notation, were not fully diffed. Do not treat this report as an exhaustive map.
