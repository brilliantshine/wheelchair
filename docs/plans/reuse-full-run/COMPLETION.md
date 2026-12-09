---
slug: reuse-full-run
date: 2026-12-08
implemented-by: Standard Claude Sonnet 5.5, GPT-6.2 Sol integration
verified-by:
  - round: 1
    lane: GPT-6.2 Sol
    checks: Standard Claude Sonnet 5.5 build and integration
  - round: 2
    lane: GPT-6.2 Sol
    checks: Standard Claude Sonnet 5.5 restart dispatch correction and integration
  - round: 3
    lane: GPT-6.2 Sol
    checks: Standard Claude Sonnet 5.5 saved-result guard and integration
  - round: 4
    lane: GPT-6.2 Sol
    checks: Standard Claude Sonnet 5.5 committed-status check and integrated main
---

# Completion Report — Reuse passing tests after docs and prompt edits

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Determine which edits can carry forward a passing run | this run, extending existing picker path and command selection | `test-support/pick-tests.js:33-47`, `:71-113`, `:177-181`, `AGENTS.md:85-93` | Real-tree picker cases and combined test command |
| 2. Recheck the changed content | this run | `test-support/test-map.json:187-290`, `protocol/app/repo-law.md:152-168`, `protocol/app/verifier.md:50-69` | Reader selection, actual focused comparison in a scratch tree, and protocol tests |
| 3. Apply coverage to the commit being pushed | this run, extending existing verification and readiness rules | `protocol/app/repo-law.md:110-180`, `protocol/app/lead.md:809-844`, `:1090-1092`, `protocol/app/sub-lead.md:355-371`, `protocol/templates/COMPLETION.md:51-65`, `docs/guide/review-and-verification.md:21-29`, `docs/guide/README.md:37` | Git publication state rehearsal, protocol tests, and source reference audit |
| 4. Validate the change | this run | `test-support/test/pick-tests.test.js:157-274`, `viewer/test/protocol-rules.test.js:366-428` | Combined command and scenario evidence below |

## Deviations from plan

The restart scenarios exercise the prompt procedures against isolated Git branch states and supplied PR statuses. No live lead was restarted or PR created. There is no application-side publication controller in this change.

## Routers

Root `AGENTS.md` documents the explicit reuse query opt-in. `protocol/app/AGENTS.md` points to the shared coverage rule in `repo-law.md`.

## Validation evidence

Integration commit before completion bookkeeping: `8095eefe9e044f9396360a0ab1b0e51436d760d0`. Comparison commit: `5740e2dca56dfffe03eefc73489458154fe2e993`.

`node test-support/supervised-run.js --timeout-ms 600000 --label full-run-reuse -- node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js viewer/test/protocol-rules.test.js`

```text
exit 0
  ...
1..107
# tests 107
# suites 0
# pass 107
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 90986.393949
```

### Reuse and verification handoff

- A real Git scratch clone queried an unchanged tested base through a later verifier prompt edit and then a guide correction. Both results were eligible and kept the same two focused commands, for `viewer/test/protocol-rules.test.js` and `machine/test/service.test.js`. Adding a change to `docs/plans/mockup-gallery/PLAN.md` returned `eligible: false` with an empty command list. An alternate later picker-code change also returned `eligible: false`. The focused map for `protocol/templates/COMPLETION.md` was tested with the integrated picker cases.
- Traced a complete passing summary from the running logs and from the pasted completion evidence. Both use the summary's actual commit as the query base. Missing evidence, a missing suite row, a surviving suite failure or an ineligible delta takes the normal full-run path. A later edit that selects only one file of a previously grouped command requires fresh results for the whole focused list.
- In a separate comparison fixture, the picker returned `eligible: true` and selected the protocol rules test after a prompt-template edit. The exact selected command exited 1 on both candidate and comparison. The same named check, “the reuse query is opted into in AGENTS.md as the shared rule runs it”, produced the identical assertion error after removing timing and source-location fields. This demonstrates the comparison permitted by the role rules. It was a deliberately seeded fixture failure.
- The guide audit compared 133 pre-existing references to changed files against the comparison tree. 130 still cite identical text. Three refer to rewritten passages that were checked against the guide claim. The new index anchor and classification citation were checked.
- The Start building and sub-lead selection passages match the comparison tree. The ordinary in-progress PR readiness and after-Done approval paths remain the routes for their respective cases.

### Publication and restart rehearsal

Ran isolated Git repositories with thread branches, local HEADs, and local bare remotes, then walked the integrated role instructions against those observations and supplied PR statuses.

| Scenario | Observed setup | Required outcome traced through the implemented rules |
|----------|----------------|---------------------------------------------------------|
| Check Once Built #1 | Both changed members were ahead and their remote thread branches matched their tips. Both PRs supplied as open at those tips; no accepted Done | Enter ordinary readiness with the two existing PRs. No push or PR creation. |
| Check Once Built #2 | Primary thread branch matched its local tip and its PR was supplied as closed; the changed secondary had no remote thread branch or PR | Enter the existing partial-set recovery, name the closed PR and the unpublished secondary, and leave the secondary pending. |
| Check Once Built #3 | Accepted Done was supplied for primary and secondary. A later approved fix added a local commit to an omitted member. It had no thread branch on its remote and no PR | Resume the fix's verification. Leave the new member unpublished until its own push gate permits publication. |
| Saved status before first push | Local single-repo done-status tip with saved active build result. No remote branch or PR | Resume final-tip checks before pushing. |
| Saved status after first push | That local tip had reached the remote branch with no associated PR | Continue with PR creation for the authorized tip. |
| Unpublished multi-repo restart | Each member had local commits ahead and neither had a remote thread branch or PR. One member's gate was still pending | Hold the first push until every changed member is covered. |
| Already partial multi-repo restart or later changed tip | One remote branch already exists while publication is still incomplete | Use partial-set recovery before another member can be pushed. |
| Accepted ship-as-is choice | Saved build result and recorded authorization, followed by ordinary completion bookkeeping | Preserve the authorized push and existing reporting. Further code or fixture changes use the normal check. |

### Full run and later checks

Independent verification passed on `d7b506f0173a03ff32048bd709e1539ca5023b0d`. The combined Spec command exited 0 with 108 passing tests. The targeted repo-law checks exited 0 with nine passing tests. The verifier reproduced all three Check Once Built outcomes against scratch Git repositories and supplied PR states.

The full runner's `summary.txt` for that commit follows verbatim.

```text
commit d7b506f0173a03ff32048bd709e1539ca5023b0d
suite viewer-browser exit 0 seconds 1262
suite viewer-node exit 0 seconds 399
suite machine exit 0 seconds 767
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 35
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 34
```

Focused checks on later commits: none.

## Known gaps / residual risks

See the scope of the isolated restart rehearsal above. The first verifier demonstrated a stale tracking ref if a freshly pushed branch is deleted before PR creation and the lead restarts. PLAN.md records this as an accepted rare path.

## Remediation rounds

### Remediation 1

The first independent verifier ran the combined command on `f65977dd303ed2a6a2218301c36536c83f913480` with 107 passes. It found a Quick and Skip restart dispatch error. T4 restricts first publication to a Full build with a saved active result and no accepted Done. Other verification levels go to ordinary readiness, and after-Done fixes still resume their own verification. The correction preserved the three-line dispatcher and the guide references.

The protocol command exited 0 with 71 passes on the integration tree. The new test fails if the previous dispatcher is restored. The independent verifier also repeated the three Check Once Built traces on isolated Git and supplied PR states and confirmed the outcomes in the table.

### Remediation 2

The second independent verifier ran the combined command on `ac825f61bcc730a2c37f9dfacbbd02261877cb00` with 108 passes. All three Check Once Built traces passed with the saved build result present. It found that a Full pre-Done multi-repo restart without a saved result could still enter first publication from the readiness section. T5 added the same entry conditions to that section and extended the regression test to check both dispatch points. The protocol command exited 0 with 71 passes.

### Remediation 3

The third independent verifier ran the combined command on `1a91a410232b5f2b2b389cebfe49474290340d34` with 108 passes and reproduced a restart with working-copy-only `status: done`. T6 makes the top-level dispatcher read PLAN.md from the committed tree, matching the first-publication and readiness rules. The protocol command exited 0 with 71 passes.

Merged upstream `0c03a01cf88596244b5136946fba1cd716152b69` before the final check. A three-way guide merge remapped role citations against the integrated role files and kept the incoming desktop header content and page citations. The Start building and build sub-lead selection passages still match the comparison tree.
