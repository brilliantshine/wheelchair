# Starting branch map (partial)

Checked at HEAD 0db94e563fef24b4c6a7b4a963597c41d341bf27. This trace is incomplete.

```text
session start -> machine fetch -> choose checkout base -> create worktree
                                             |
                                             v
                          report detected repository default -> update thread
```

Session start forwards `input.base` and the thread's `default_branch` (viewer/app/sessions.js:982). A new single-repository checkout fetches origin and uses `input.base` or `origin/<default>`; fetch and worktree failures abort (machine/service.js:1834). It reports the detected default even if `input.base` differs (machine/service.js:1837, machine/service.js:1848). Detection uses origin/HEAD, then remote show, then main (machine/service.js:1924).

For multi-repo workspaces each repository has a separately detected default. Missing worktrees are fetched; a worker starts from the thread branch unless given `input.base`, while other branches use that input or the remote default (machine/service.js:1877). Existing checkouts still report the newly detected default (machine/service.js:1880). The hub copies returned member defaults, sets the thread default from the primary, or assigns the returned single-repo default (viewer/app/sessions.js:497). A later start can therefore overwrite the thread value with the detected repository default (machine/service.js:1906, viewer/app/sessions.js:507).

Plan discovery validates its supplied default and attempts merge-base against the remote ref, then the local ref (machine/service.js:116, machine/service.js:134, machine/service.js:215). Thread plan reads supply the primary default or main (viewer/app/threads.js:963). Permit validation rejects a PR whose base differs from a nonempty thread default (viewer/app/cards.js:50); build validation compares each PR base to its member default (viewer/app/cards.js:253). The machine invokes `gh pr create` with supplied arguments (machine/service.js:7335); caller arguments are not yet traced.

Verifier instructions default the comparison commit to `git merge-base origin/<default branch> HEAD` (protocol/app/verifier.md:87); sub-lead briefs include a picker base (protocol/app/sub-lead.md:373). Lead instructions call for merging the default branch before finishing (protocol/app/lead.md:1360).

## Switching a running thread

The CLI and service allow fetch, commit, merge, cherry-pick, revert, push, PR creation and worker-worktree removal; reset and rebase are not offered (viewer/app/wc.js:74, machine/service.js:7309). The service passes cherry-pick arguments to Git in the caller's worktree with identity settings, and returns Git's status and output (machine/service.js:7316, machine/service.js:7332). Push arguments pass through without a force flag filter in this handler (machine/service.js:7334, viewer/app/wc.js:91); the existing-PR finishing protocol separately forbids force pushes in that workflow (protocol/app/lead.md:1472). No offered operation resets the checkout onto another base (machine/service.js:7309).

The PR operation invokes `gh pr create`, not `gh pr edit --base` (machine/service.js:7335). The PR gate rejects a base different from the thread default and does not count checks as matching (viewer/app/pr-gate.js:21, viewer/app/pr-gate.js:52); auto-merge judges each member against its recorded default (viewer/app/auto-merge.js:161).

A title card changes the thread title in the card handler (viewer/app/cards.js:513). The board CLI sends a place action (viewer/app/wc.js:437), routed to the board placement handler (viewer/app/routes.js:1185). A permit instead requires a user allow press, after which the hub checks conflicts and assigns `thread.target_pr` (viewer/app/threads.js:1241); the enclosing card flow saves the thread (viewer/app/threads.js:1269). Machine session records capture default branch, branch, worktree and member repos at start (machine/service.js:2532, machine/service.js:2545), and are persisted (machine/service.js:2665); the hub separately holds member defaults (viewer/app/sessions.js:507).

Comparison media captures the repository default and checkout SHA as evidence (viewer/app/comparison-media.js:100). Live restart saves a default branch field and can carry it into a replacement (viewer/app/live-restart.js:27, viewer/app/live-restart.js:541). Existing session records and worktrees can retain old base-related state (machine/service.js:2545); the complete live-session and evidence inventory and any propagation mechanism remain unchecked.

## New thread screen (partial)

The page loads `/new-thread?machine=...` and `/multi-repo-projects` together, filtering multi-repo projects to the selected machine; if the latter fails the single-repo picker still works (viewer/pages/new.js:545, viewer/pages/new.js:554). The picker combines saved, found, previously used and multi-repo projects (viewer/pages/new.js:385). Changing machine clears the selection and reloads; changing project reloads board groups (viewer/pages/new.js:588, viewer/pages/new.js:606). Group choices come from `/boards` for that machine and project and are added to the body only if still valid (viewer/pages/new.js:362, viewer/pages/new.js:378).

Starting posts project and machine, optional group and verification, and message or title to `/threads`; attachments are sent afterward (viewer/pages/new.js:925, viewer/pages/new.js:941, viewer/pages/new.js:950). Saving an idea posts the same endpoint with `stub: true`, message and optional file count and title (viewer/pages/new.js:962, viewer/pages/new.js:975).

## Not checked

Map refresh comparisons against origin/main; New thread controls and creation timing; restart, account switch, lead replacement, worker and verifier paths in full; every default-branch consumer and independent recomputation; complete protocol rules and how agents learn the base; stubs, follow-ups, packages, saved ideas and imports; project settings; branch listing and creation routes, credentials and errors; deleted, renamed and force-pushed base behavior beyond the plan lookup above; relevant tests; hub/machine version mismatch. Further mapping is required before planning.

The default_branch consumers, protocol wording, wc.js git PR arguments, moving commits between bases, and deleted or renamed base branches are covered by separate research.
