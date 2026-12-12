---
slug: engineering-agent-pilot
date: 2026-12-11
implemented-by: Claude Sonnet 5.5 (Standard worker), GPT-6.2 Sol (build sub-lead)
verified-by:
  - round: 1
    lane: GPT-6.2 Sol
    checks: Claude Sonnet 5.5
  - round: 2
    lane: Claude Opus 5.5
    checks: Claude Sonnet 5.5 and GPT-6.2 Sol
  - round: 2
    lane: GPT-6.2 Sol
    checks: Claude Sonnet 5.5 and GPT-6.2 Sol
  - round: 3
    lane: Claude Opus 5.5
    checks: Claude Sonnet 5.5 and GPT-6.2 Sol
  - round: 3
    lane: GPT-6.2 Sol
    checks: Claude Sonnet 5.5 and GPT-6.2 Sol
---

# Completion Report — Engineering advice in planning

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| 1. Publish an opt-in playbook | this run | `protocol/app/engineering-pilot.md:3`, `protocol/app/AGENTS.md:24`, `docs/guide/recipes.md:61`, `docs/guide/README.md:207` | Guide walkthrough, protocol test and change boundary |
| 2. Compare designs inside planning | this run | `protocol/app/engineering-pilot.md:13`, `protocol/app/engineering-pilot.md:22`, `protocol/app/engineering-pilot.md:32` | Shared-rule walkthrough and check against the existing lead instructions |
| 3. Test one future change on the built feature | this run | `protocol/app/engineering-pilot.md:36`, `protocol/app/engineering-pilot.md:42`, `protocol/app/engineering-pilot.md:44`, `protocol/app/engineering-pilot.md:46`, `protocol/app/engineering-pilot.md:52`, `protocol/app/engineering-pilot.md:62`, `protocol/app/engineering-pilot.md:64` | Report-only, scoring and unavailable-trial walkthroughs |
| 4. Report the result and leave adoption open | this run | `protocol/app/engineering-pilot.md:66`, `protocol/app/engineering-pilot.md:70`, `protocol/app/engineering-pilot.md:72` | Attribution, stale-evidence and handoff walkthroughs |

## Deviations from plan

The app returned `hub unavailable` on three attempts to launch the remediation worker. The build sub-lead made the three documentation clarifications directly. The independent recheck uses a fresh verifier.

## Routers

`protocol/app/AGENTS.md:24` routes a feature lead to the playbook on explicit request for one trial. The user guide index links to the opt-in recipe. The diff since approval contains the four documentation paths and plan records.

## Validation evidence

The integrated build at `5d2eca508` passed `npm --prefix viewer test -- test/protocol-rules.test.js` (exit 0):

```text
1..78
# tests 78
# suites 0
# pass 78
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

`git diff --check 5f5ef6a524c7c559560e5d37ced7a71830df3384 HEAD` exited 0 with no output. The picker selected whole suites only, covered by the starter's full run after independent verification. Check Once Built has no rows.

### Walkthrough of the integrated documents

- The guide index resolves to the exact recipe heading. The recipe gives the approved opt-in sentence, points to the playbook in the feature lead's named Wheelchair checkout and identifies the later feature's completion record and thread summary. The router limits use to a single opt-in trial.
- Consider a rule that rejects blank names in a UI, an import and an API. The lead saves an estimated design, such as checks inside those callers, plus a fixed follow-up to reject whitespace-only names while preserving valid names and the three callers' error behavior. A planning assignment on the saved commit compares that design with a shared validator, cites source at the callers and the proposed owner and explains the trade-offs. The lead checks the cited evidence, closes the assignment and puts adopted boundaries in the normal Spec before approval.
- After integration, the exercise brief gives the fresh worker the fixed request and preservation cases. A history-free export keeps source, tests and routers while excluding the plan and other answer-bearing records. The worker records its initial owner and paths before editing. If the shared validator is the owner, the scratch change adjusts its predicate and exercises all three callers and valid-name cases against the patched copy with isolated inputs. The sub-lead inspects and reruns that copy and verifies that only the report would merge. Any claim that the advice reduced the paths which need a behavioral edit is an observation about the patch compared with an estimate about the initial design.
- Two passing runs with the required coverage support a check pass. The same behavioral assertion failing on both runs means fail. A runner that cannot start or an unresolved difference between the two runs means could not try. Finding the owner after seeing it in the plan also means could not try. A complete report can close the exercise at any score. A later change to the owner, caller paths or focused checks makes old evidence commit-specific and leaves the final result inconclusive unless that evidence still applies.
- For a refused launch or failed ordinary recovery, the sub-lead records the reason and inconclusive outcome and closes the exercise. Ordinary review and verification still run. Without opt-in, or when the feature lacks a real design choice or a plausible follow-up, the feature follows its ordinary workflow. These were walkthroughs of the instructions. The actual engineering trial belongs to a later opt-in feature thread.

### Full run and later checks

Both round 2 verifiers passed on `f790c600a7a985e9a9eb68c4ba92a2dd3af04a59`. The initial full run had unmatched failures. [REMEDIATION-2.md](REMEDIATION-2.md) retains its summary, comparison evidence and retry commands.

Both round 3 verifiers passed on `78ef815ebff5e9b9d1c7dfd4936a5ecd3fb2afa9`. Each passed the protocol test, comparison diff check, nine polling tests, the Chromium board retry and the six Firefox retries. The two desktop-only tests skipped their phone variants as configured. The picker found no focused commands between the first run and this commit.

The full retry used four browser workers and ran all nine suites. Its summary follows.

```text
commit 78ef815ebff5e9b9d1c7dfd4936a5ecd3fb2afa9
suite viewer-browser exit 1 seconds 1960
suite viewer-node exit 0 seconds 604
suite machine exit 1 seconds 761
suite test-support exit 0 seconds 84
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 23
suite install exit 0 seconds 99
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 36
```

Every nonzero result matched the same test and error on comparison commit `5f5ef6a524c7c559560e5d37ced7a71830df3384`.

- Browser, eight failures. Each of `viewer/test/app-accounts.spec.js:748`, `:756`, `:763` and `:771` reproduced in both Chromium and Firefox. The `#lead-wait` assertions expected a number after “about” and observed a value beginning with “Sat”. The comparison command was `npm --prefix viewer run test:browser -- app-accounts.spec.js --grep 'lead waiting line' --workers=1`. All other browser cases passed or skipped as configured.
- Machine, one failure. `node --test machine/test/name-guard.test.js` reproduced the same strict deep-equality failure for “tool names do not dispatch outside connectors” at `machine/test/name-guard.test.js:143`, reporting the same references at `viewer/pages/settings.js:2801` and `:2803`.

The eight unmatched failures from the first run passed in the full retry. There were no unmatched failures in the retry. No focused suite checks were required after the tested commit.

## Known gaps / residual risks

The impact of engineering advice can be measured during the later feature trial. This build verifies the instructions.

## Remediation rounds

Attempt 1 checked `d31117f6a8f1a18a7b85ca46e318aee2ea88d027`. The independent verifier passed the protocol test and comparison diff check and found three documentation gaps. [REMEDIATION-1.md](REMEDIATION-1.md) records the findings and tasks.

On `dffa6f782`, the build sub-lead checked that the worker submits provisional outcomes, the sub-lead records the final scores, cleanup can proceed after an unavailable rerun is documented, and a recoverable refusal takes the normal recovery path. The rerun of `npm --prefix viewer test -- test/protocol-rules.test.js` exited 0 with 78 passing tests and zero failures. `git diff --check 5f5ef6a524c7c559560e5d37ced7a71830df3384 HEAD` exited 0 with no output.
