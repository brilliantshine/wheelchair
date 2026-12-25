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

## Not checked

Map refresh comparisons against origin/main; New thread controls and creation timing; restart, account switch, lead replacement, worker and verifier paths in full; every default-branch consumer and independent recomputation; complete protocol rules and how agents learn the base; stubs, follow-ups, packages, saved ideas and imports; project settings; branch listing and creation routes, credentials and errors; deleted, renamed and force-pushed base behavior beyond the plan lookup above; relevant tests; hub/machine version mismatch. Further mapping is required before planning.
