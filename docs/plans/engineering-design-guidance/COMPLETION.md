---
slug: engineering-design-guidance
date: 2026-12-13
implemented-by: "Standard (gpt-6.1-terra)"
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: Standard (gpt-6.1-terra)
---

# Completion Report — Compare designs when ownership is in question

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1. Design comparison in the lead protocol | this run | `protocol/app/lead.md:423-434` and `:480-484` | Protocol and machine checks, established-owner and two-owner walkthroughs, plan record inspection |
| S2. Ownership evidence in normal review and verification | this run | `protocol/app/verifier.md:45-48`; existing reviewer lenses at `protocol/app/reviewer.md:31-38` | Protocol and machine checks, missed-migration walkthrough, reviewer diff comparison |
| S3. Guide and optional exercise | this run | `docs/guide/README.md:211`, `docs/guide/recipes.md:59-67`, `protocol/app/engineering-pilot.md:3` and `:74` | Opt-in walkthrough, rendered Markdown and link checks, source comparison and pilot report reads |

## Deviations from plan

None.

## Routers

The existing `protocol/app/AGENTS.md` entry accurately routes the lead to the playbook for an optional one-feature trial. The guide index now points readers to both ordinary design comparison and the optional exercise through the existing recipe anchor.

## Validation evidence

The integrated validation runs below used the documentation revision at `fac38eaeff1e1abc629201d2b035e7cd7d12c3e5`. The verification revision includes the final guide adoption citation adjustment.

### Walkthroughs

| Case | Observed path |
|------|---------------|
| Ordinary fix with an established owner | A bug in an existing retry-window rule can affect initial delivery and retry. The two callers still share the established owner. `lead.md:423-428` sends the fix through the ordinary path without a comparison assignment. |
| Planned feature with two credible owners | For a planned retry policy shared by two entry points, both extending the current delivery module and extracting an attempt-policy owner are credible. `lead.md:423-434` calls for the existing bounded assignment to compare ownership, caller responsibilities and near-term trade-offs with evidence. The assignment can use a specific follow-up such as a different automatic-retry window to test a claim about future changes. The ordinary comparison proceeds on the planned workflow. |
| Opted-in feature with a realistic follow-up | The same planned feature qualifies when the user opts in and names a plausible follow-up. `lead.md:426-428` routes the lead to `engineering-pilot.md:5-18` before dispatch. The lead commits the initial design as an estimate and fixes the follow-up and preservation constraints on that input. `engineering-pilot.md:34-68` schedules a fresh worker after integration, scrubs source into an isolated scratch copy, keeps only the report on the branch, and scores discovery, change and rerun evidence. This was a walkthrough of the approved procedure. |
| Missed migration with an unchanged caller | Suppose the approved Spec names the attempt-policy owner plus automatic and manual retry callers and requires both to delegate while preserving their durations. A patch adds the owner and updates automatic retry, while unchanged manual retry still computes the duration locally. Both behavior checks could pass. The verifier follows the full Spec boundary at `verifier.md:45-48`, reads the manual source, and reports a placement gap citing that independent policy and the new owner. |
| Plan review and implementation handoff | The recommendation, alternative, trade-offs and adoption rationale go in the Decision Log. The Spec names the owner, both entry points, what they delegate and expected preservation. The existing intent lens asks whether the chosen owner fits the goal. The mechanics lens asks whether the owner and covered callers can be located and checked. `lead.md:480-484`, `reviewer.md:31-38` and `verifier.md:45-48` give each role the evidence for its existing check. |

### Diff, rendering and evidence

- Comparison commit `7dcea8804446fd83ff06e317b233f5013e7722f8`. The approved `git diff --check "$(git merge-base HEAD origin/main)" HEAD` exited 0 with empty output. The approved `git diff "$(git merge-base HEAD origin/main)" HEAD -- protocol/app docs/guide` was read in full. The reviewer file has an empty diff. The playbook changes affect its introduction and adoption caution. The exercise mechanics and scoring text are identical at both revisions.
- Rendered the lead, verifier, playbook, app router, guide index and recipe through `viewer/pages/markdown.js` in headless Chromium. Inspected the rendered planning-assignment heading and adoption list, the verifier's per-Spec list, the playbook's eligibility and baseline sections, and guide navigation. Resolved the index recipe anchor, direct lead-rule link, playbook links and both pilot heading links against their Markdown targets.
- Compared 124 existing guide citations with their original source positions using a line map from the comparison commit. Inspected new recipe citations and both original trial reports. Search scored three passes at `docs/plans/thread-history-search/COMPLETION.md:139-141` and measured the built path at `:145`. Message start scored three passes at `docs/plans/confirm-agent-message-start/COMPLETION.md:130-132` and identified the initial design as an unbuilt, untimed estimate at `:136`. The guide claims three passes for each trial and no established time savings.

### Focused tests

`npm --prefix viewer test -- test/protocol-rules.test.js`

```text
exit 0
1..78
# tests 78
# suites 0
# pass 78
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 148.586855
```

`bash machine/test/run.sh machine/test/service.test.js machine/test/package.test.js machine/test/assistant.test.js`

```text
exit 0
1..255
# tests 255
# suites 0
# pass 255
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 93699.219169
```

### Full run and later checks

Independent verification passed on `97f1f39163904f542a16ce09dcadd942976bc4b2`, including 78 protocol checks, 255 targeted machine checks, all four scenario walkthroughs and Markdown and source checks. The full run tested that revision.

```text
commit 97f1f39163904f542a16ce09dcadd942976bc4b2
suite viewer-browser exit 1 seconds 1414
suite viewer-node exit 0 seconds 456
suite machine exit 1 seconds 766
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 76
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

Both nonzero suites had one failed assertion each. Each reproduced on comparison commit `7dcea8804446fd83ff06e317b233f5013e7722f8`.

- Machine, `machine/test/name-guard.test.js:143`, “tool names do not dispatch outside connectors”. `bash machine/test/run.sh machine/test/name-guard.test.js` exited 1 at the comparison commit with the same `ERR_ASSERTION` and the same two provider-order lines at `viewer/pages/settings.js:2801` and `:2803`.
- Firefox, `viewer/test/app-project-board.spec.js:397`, “keyboard visibility save restores focus only when focus is lost”. Both runs reached `:402:77` and timed out after 5,000 ms waiting for “Show Backlog in threads list” to disable after the second Space. The first 12 isolated baseline repeats passed. The matching failure reproduced with `npm --prefix viewer run test:browser -- app-project-board.spec.js --project=firefox --grep 'keyboard visibility save restores focus only when focus is lost' --workers=6 --repeat-each=48 --max-failures=1`. The candidate browser suite had 3,372 passes and 57 skips.

Focused checks on later commits are unnecessary for this record-only update. The full run covers the verified revision, with the recorded comparison evidence.

## Known gaps / residual risks

No feature gaps found. The two full-run failures reproduced at the comparison commit as recorded above.

## Remediation rounds

None.
