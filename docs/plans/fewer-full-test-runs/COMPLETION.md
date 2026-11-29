---
slug: fewer-full-test-runs
date: 2026-11-29
implemented-by: standard / gpt-6.1-terra (T1–T4)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1–T4)
---

# Completion Report — Fewer full test runs during verification

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1.1 Sub-lead step 3: defer full run until after verifiers pass; retain comparison commit, picker base, `Full run: by the starter`, retry commands, and progress rules | this run | `protocol/app/sub-lead.md:278-295` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 1.2 Sub-lead step 4: check coverage, run full run in background and wait after verifiers pass, handle no-`summary.txt` setup exit, paste `summary.txt` on pass before `phase: clean`, treat non-baseline failures as `must-fix` with `REMEDIATION-N.md` retry metadata and two-attempt/step-6 escalation | this run | `protocol/app/sub-lead.md:307-331` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 1.3 Sub-lead step 4a & step 1/1a: record `(<commit>)` in lighter-mode deferral marker, gate finish on full run, recover pending full-run failure metadata on any `status: verifying` restart, and scope step 1a short-circuit to target or `docs/plans/`-only descendants | this run | `protocol/app/sub-lead.md:39-54`, `protocol/app/sub-lead.md:346-353` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 2.1 Lead Picker and full run: run full run only after verifier passes (unless covered), handle setup exits without charging an attempt, treat non-baseline failures as always `must-fix`, retry with verifier first + failing file(s)/suite command, note skipped full suite on push-as-is | this run | `protocol/app/lead.md:120-150` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 2.2 Lead step 1 (small fix): brief includes bases and `Full run: by the starter`; full run starts only after verifier passes; `phase: clean` only after both pass | this run | `protocol/app/lead.md:201-215` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 2.3 Lead step 9 (after-done fix): remove concurrent full-run launch; run full run only after verifier passes (including after merging extra `origin/wc/<thread-id>` commits) | this run | `protocol/app/lead.md:586-604` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 2.4 Lead Making the pull request mergeable steps 6 & 7: step 6 keeps budget exemption and escalates either verifier or post-verifier full-run failure to `needs`; step 7 runs verifier first then full run after pass, with full-run failure retry naming failing file(s)/suite command | this run | `protocol/app/lead.md:784-806` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 3 Verifier: authorize brief-named retry test file(s)/suite command, keep exclusion of full run and unpicked whole suites, update explanation to post-verifier full run, align main-comparison unit wording with D7 | this run | `protocol/app/verifier.md:45-64` | `node --test viewer/test/protocol-rules.test.js`; stage-handoff walkthrough |
| 4 Protocol rules test: verify prohibited concurrent phrases, post-verifier sequencing across all three role files, and verifier retry authorization while preserving all existing assertions | this run | `viewer/test/protocol-rules.test.js:192-203` | `node --test viewer/test/protocol-rules.test.js` (51/51 pass) |
| 5 Non-goals and boundaries: strict scope (4 files only), no settings/UI/test-support/repo-law/AGENTS/CONTRIBUTING edits, all existing protocol tests preserved | this run | `git diff --stat 6c2aad2f94461bdcce7960a12ef8d6d03f85011e..HEAD` | `node --test viewer/test/protocol-rules.test.js` (all 50 prior + 1 new pass) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched in a way that became untrue.

## Validation evidence

### `node --test viewer/test/protocol-rules.test.js`

```text
✔ worker permits its own commands (1.287855ms)
✔ mapper permits its own commands (0.302156ms)
✔ designer permits its own commands (0.286938ms)
✔ sub-lead permits its own commands (0.610692ms)
✔ lead permits its own commands (0.8506ms)
✔ cards permits its own commands (1.242971ms)
✔ worker reports conflicts instead of stopping silently (0.227075ms)
✔ mapper reports conflicts instead of stopping silently (0.132663ms)
✔ designer reports conflicts instead of stopping silently (0.155354ms)
✔ sub-lead reports conflicts instead of stopping silently (0.248056ms)
✔ reviewer reports obstacles instead of stopping silently (0.303957ms)
✔ verifier reports obstacles instead of stopping silently (0.277742ms)
✔ worker waits for background work in the foreground (0.144633ms)
✔ mapper waits for background work in the foreground (0.073262ms)
✔ designer waits for background work in the foreground (0.048971ms)
✔ sub-lead waits for background work in the foreground (0.069462ms)
✔ reviewer waits for background work in the foreground (0.053411ms)
✔ verifier waits for background work in the foreground (0.095042ms)
✔ each schema kind has one card section, in its intended file (9.401243ms)
✔ lead has no obsolete read pointer (0.152224ms)
✔ sub-lead has no obsolete read pointer (0.108413ms)
✔ worker has no obsolete read pointer (0.095312ms)
✔ mapper has no obsolete read pointer (0.071742ms)
✔ designer has no obsolete read pointer (0.120233ms)
✔ reviewer has no obsolete read pointer (0.076362ms)
✔ verifier has no obsolete read pointer (0.082002ms)
✔ cards has no obsolete read pointer (0.078442ms)
✔ lead has the direct pointer fallback (0.4342ms)
✔ sub-lead has the direct pointer fallback (0.466906ms)
✔ worker has the direct pointer fallback (0.105122ms)
✔ mapper has the direct pointer fallback (0.106562ms)
✔ designer has the direct pointer fallback (0.063662ms)
✔ reviewer has the direct pointer fallback (0.050771ms)
✔ verifier has the direct pointer fallback (0.092472ms)
✔ repo law paths are ordered and kept in one file (1.818407ms)
✔ verifier reports repo law gaps from the merge-base (0.132793ms)
✔ repo law breaks are always fixed and asides do not read it (0.106933ms)
✔ sub-lead uses the binding sizing command and no-scout fallback (0.206245ms)
✔ sub-lead briefs say role rules are in starting instructions (0.118952ms)
✔ worker preserves suite exit status (0.106693ms)
✔ verifier preserves suite exit status (0.106703ms)
✔ lead finishing steps point to mergeability before done (0.303887ms)
✔ done card table lists the pushed head (0.162234ms)
✔ lead.md has the Other leads on this machine section, as a standing rule (0.43295ms)
✔ lead.md Overlap questions covers any project, earlier chat, finished check and re-ask (0.497561ms)
✔ lead.md Restarting what died resolves an unrecorded chat answer (0.482421ms)
✔ sub-lead posts screenshots as image cards (0.150583ms)
✔ verification levels carry the build outcome across roles (0.46037ms)
✔ done and check rules preserve verification evidence (0.365478ms)
✔ full-run scope is consistent with repo law (0.583002ms)
✔ full run follows passing verifiers and retries prior failures (0.931521ms)
ℹ tests 51
ℹ suites 0
ℹ pass 51
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 85.130807
```

### Protocol stage-handoff walkthrough

Reviewed the full diff across `protocol/app/sub-lead.md`, `protocol/app/lead.md`, and `protocol/app/verifier.md` together:
- **(a) Build verification handoff:** `sub-lead.md:278-295` briefs the verifier with comparison commit, picker base, `Full run: by the starter`, and any retry-named failing test file(s)/suite command without launching a concurrent full run; `verifier.md:45-64` runs Spec commands, picked individual test files, and brief-named retry commands while skipping picker-only whole suites because the starter runs the full run after verifiers pass, and aligns main-comparison unit wording with D7; `sub-lead.md:307-331` checks coverage and runs the full run in the background (waiting in the foreground) only after verifiers pass, pastes `summary.txt` into `COMPLETION.md` before `phase: clean` and build `result`, and routes non-baseline failures as `must-fix` into `REMEDIATION-N.md`; `lead.md:744-755` consumes the build `result` and sets `done.verified` consistently.
- **(b) Lighter-mode deferral & restart:** `sub-lead.md:346-353` records `Deferred and finished at the user's choice (<commit>)` naming the pre-Log target commit and runs the full run if uncovered; `sub-lead.md:39-54` recovers `REMEDIATION-N.md` full-run retry metadata on any `status: verifying` restart and scopes step 1a's finish short-circuit to the target commit or `docs/plans/`-only descendants.
- **(c) Lead-owned flows:** `lead.md:120-150`, `201-215`, `586-604`, and `784-806` consistently run verifiers first and the full run only after verifiers pass (unless covered or pushed as it is), preserving step 6's budget exemption and immediate `needs` escalation on either verifier or full-run failure, and step 7's two-attempt repair loop with retry-named failing file(s)/suite command.

### Full run (`bash test-support/full-run.sh`) on `ff974bc1f767b8e3fb95e248adf259dfc78af4d2`

```text
commit ff974bc1f767b8e3fb95e248adf259dfc78af4d2
suite viewer-browser exit 1 seconds 435
suite viewer-node exit 1 seconds 110
suite machine exit 1 seconds 164
suite test-support exit 0 seconds 40
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 52
suite sudo-helper exit 1 seconds 9
```

**Baseline comparison against `6c2aad2f94461bdcce7960a12ef8d6d03f85011e` (`origin/main` merge-base):**
- `viewer-node`: 2 failures in `viewer/test/app-slug.test.js` (`a plan directory committed on the thread branch is found against its upstream` and `a file committed into an existing plan directory does not claim that plan`, both `actual: [], expected: ['new-thing']`). Confirmed identically failing on `6c2aad2f`.
- `machine`: 3 failures (`machine/test/aside-turns.test.js:153` `'failed' !== 'ok'`, `machine/test/harness-install.test.js:13` `1 !== 22`, `machine/test/kimi.test.js:166` `Error: Kimi Code is not installed`). Confirmed identically failing on `6c2aad2f`.
- `sudo-helper`: `python3 -m unittest discover -s sudo-helper/test` passed (9/9 OK); `bash sudo-helper/test/install-test.sh` exited 1 at `[[ 775 == 755 ]]` on `/usr/local/lib/wheelchair-sudo` (environment umask `0002`). Confirmed identically failing at the same check on `6c2aad2f`.
- `viewer-browser`: 1793 passed, 1 Firefox timeout (`test/app-settings.spec.js:2040:3 › live refresh › a late reserved-provider read never undoes a balancing save`). Re-ran `npm --prefix viewer run test:browser -- --project=firefox test/app-settings.spec.js -g "a late reserved-provider read never undoes a balancing save"` on `ff974bc1`: passed in 1.7s (`exit 0`, transient parallel-load timeout unrelated to protocol/test edits).

## Known gaps / residual risks

- Accepted risk from `PLAN.md` (review-round-2): if a sub-lead dies mid-full-run in `full` mode, restart re-runs verifiers before the full run instead of skipping straight to step 4.

## Remediation rounds

*(None yet.)*
