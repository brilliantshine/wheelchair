# Map: thread rounds runtime (partial)

Checked against: `4db03142fec2e0164a9a6aae1ff7a3336c2991d6` (origin/main). Files covered: `viewer/app/views.js`, `viewer/app/documents.js`, `viewer/app/planning.js`, `viewer/app/cards.js`, `viewer/app/status.js`, `viewer/app/branch-name.js`, `viewer/app/pr-gate.js`, `viewer/app/completion-merges.js`, `viewer/app/follow-through-consent.js`, `viewer/app/threads.js`, `viewer/app/handoff.js`, `viewer/app/package-completion.js`, `machine/service.js`, `machine/lib/native/documents.js`, `machine/lib/thread-branch.js`.

```text
lead starts -> thread branch and checkout saved -> plan slug discovered and saved
 -> approval -> build -> Done -> completion evidence -> merged card
 -> later request -> consent -> existing gates still see prior thread state
```

The lead's first worktree records one thread branch; fresh creation fetches and creates it from the default branch, but the git broker exposes fetch, commit, merge, cherry-pick, revert, push, PR and worker cleanup, with no checkout or reset operation (`viewer/app/sessions.js:493`, `machine/service.js:1836`, `machine/service.js:7309`). Branch validation permits the ID-only name or a named branch ending in the thread ID; the rename flow changes the original branch and session records, not a round identity (`machine/lib/thread-branch.js:24`, `viewer/app/branch-name.js:15`, `viewer/app/branch-name.js:45`).

A plan slug is persisted only if unset; discovery returns a slug only when exactly one new plan directory is found relative to the default-branch merge base, and skips discovery when a slug already exists (`viewer/app/views.js:69`, `viewer/app/views.js:105`, `viewer/app/views.js:134`). Two newly added directories thus yield no discovery; after the old plan is incorporated in the merge base, one new directory can be discovered only if the saved slug is cleared. Machine native document assignment pins a slug to checkout identity and validates the live branch (`machine/lib/native/documents.js:43`, `machine/lib/native/documents.js:51`, `machine/lib/native/documents.js:135`). Sidebar document access requires the thread slug to match the requested link (`viewer/app/documents.js:59`, `viewer/app/documents.js:72`).

The latest non-retracted, non-replaced Done remains current until another Done appears (`viewer/app/cards.js:137`). The status resolver gives newer progress and active post-verification priority, then merged and Done, then plan status; planning or review without a newer progress card will therefore still show Merged (`viewer/app/status.js:87`). Completion evidence records distinct snapshots and can retain historical merges (`viewer/app/completion-merges.js:76`, `viewer/app/completion-merges.js:99`). Package completion already recognizes newer progress or post-verification as reopened work (`viewer/app/package-completion.js:42`).

The in-place fix consent gate checks current PRs and refuses when all are merged (`viewer/app/follow-through-consent.js:84`, `viewer/app/follow-through-consent.js:105`). Export refuses a non-package thread if any merged card exists, independently of whether subsequent work exists (`viewer/app/handoff.js:365`).

## Not checked

Complete branch push restrictions, branch-name reuse after squash or rebase, remote deletion races, multi-repo and target PR flows, all card lifecycle gates, restart and compaction behavior, full merge sweep, user interface, protocol and guide, archive preservation, and all tests. This is a partial map, not an exhaustive account of round-two behavior.
