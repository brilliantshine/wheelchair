# Map: post-verify card

```text
build verifier -> full run -> PR readiness -> done -> steps-only verifier -> check -> auto-merge
                                                  |
                                            proposed Skip / gate
```

The current flow and source pointers are in [post-verification-lifecycle](../../maps/post-verification-lifecycle.md), checked against origin/main `7d954d96326e340d87ba86e79583be0131697891`. Existing maps for thread cards, done, auto-merge, status, sessions, full runs, progress and card closure changed since their recorded commits; the focused map rechecks the paths relevant here. The worktree differs from that origin commit only in two unrelated terminal links in the covered files (`viewer/pages/thread.js:483`, `viewer/pages/thread.js:1811`).

- The requested gate changes the order: Step 10 requires an accepted `done` before the steps-only verifier and check; the hub refuses a `check` without current `done` (`protocol/app/lead.md:649`, `viewer/app/cards.js:259`). Done currently marks the thread finished and unpins progress (`viewer/app/status.js:26`, `viewer/app/cards.js:98`).
- Skip needs to identify and stop the relevant work: verifier sessions have a starter and role, but steps-only is a brief, while the full run is a starter-owned shell command (`viewer/app/sessions.js:353`, `protocol/app/lead.md:679`, `protocol/app/sub-lead.md:328`). Stop can remain pending (`viewer/app/sessions.js:977`). Quick and skip already mean no normal post-done check, and restart derives its choice from `done.verification` (`protocol/app/lead.md:647`).
- A new card needs schema, acceptance, UI rendering and press handling, with state and restart/race semantics; auto-merge currently starts only on accepted `check` and requires matched steps and verified done cards (`viewer/app/card.js:228`, `viewer/app/cards.js:383`, `viewer/pages/thread.js:1104`, `viewer/app/threads.js:595`, `viewer/app/auto-merge.js:27`). Archive is a separate control that stops sessions (`viewer/pages/thread.js:513`, `viewer/app/threads.js:342`).

Not checked: machine service stop implementation, all other card kinds, full test coverage, and all imported/multi-repo edge cases.
