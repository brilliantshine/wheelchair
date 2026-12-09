# Map: reuse a passing full run after a prose or prompt fix

Checked against: `5740e2dca` (origin/main). It differs from this branch only in `protocol/app/lead.md:105-107` and `viewer/app/follow-through.js`; line numbers below are unaffected. Picker and runner detail: [full-test-runs](../../maps/full-test-runs.md).

## Flow

The rules already have reuse. A commit with a passing full run is **covered**. So is a descendant `Y` of a covered `X` when the picker selects **nothing** for `X..Y` (`protocol/app/lead.md:204-207`; `protocol/app/sub-lead.md:353-355`). A follow-up fix still gets a fresh verifier; only then is coverage asked.

```text
passing full run on X
      |
follow-up fix -> commit Y -> fresh verifier -> picker X..Y selects nothing?
                                                |            |
                                               yes           no (even one test file)
                                                |            |
                                          push, no run    all suites again
```

## Where a full run is demanded

Only in `full` threads of a project with the opt-in heading (`protocol/app/lead.md:184-186,228-234`).

| Entry point | Rule |
|---|---|
| Initial build | after verifiers pass, unless covered (`sub-lead.md:353-366`) |
| Verification remediation | no run between rounds; one after the verifiers pass (`sub-lead.md:333-335,370-373`). Normally no earlier passing run exists to reuse here |
| Lighter mode "Defer them and finish" | unless covered (`sub-lead.md:394-396`) |
| Small fix | `lead.md:276-282` |
| After-done fix, incl. its remote-branch merge | `lead.md:850-865` |
| Check it yourself "Fix it now" | goes through the after-done path (`lead.md:977-983`). The steps-only verifier itself only tries the listed steps (`verifier.md`, "Steps only") |
| PR readiness: head moved | `lead.md:1129-1136` |
| PR readiness: conflict, behind, failed check | `lead.md:1137-1153` |
| Rejected push, someone else's PR | via the two rows above and the small-fix path (`lead.md:1218-1235`, and "Every push here" in Making the pull request mergeable) |
| Multi-repo | decided per changed repo, own summary (`sub-lead.md:273`) |

All paths are under `protocol/app/`. `lead.md:207` says every uncovered push, "including a conflict-free merge of the default branch", gets a run. A merge that brings code from main will not be covered; Collin's request is about prose fixes only.

`Check Once Built` checks are separate from the full run and are reused on restart when their evidence still covers the build (`sub-lead.md:280-285`).

## What the picker says today

Measured by committing a one-line edit per file in a scratch clone and running `test-support/pick-tests.js`.

| Edit | Picked | Reused today? |
|---|---|---|
| `README.md`, `CONTRIBUTING.md`, root or `viewer/` `AGENTS.md`, `viewer/README.md`, `docs/guide/**`, `docs/plans/**/*.md` | nothing | yes |
| `machine/AGENTS.md`, `machine/API.md`, `viewer/app/AGENTS.md`, `viewer/app/API.md` | `machine/test/name-guard.test.js` | no |
| anything under `protocol/` (role prompt, template, router) | all 9 suites | no |
| `.md` under `codex/`, `sudo-helper/`, `sensitivity/`, `connectors/` (checked); `install/`, `test-support/` map the same way | all 9 suites | no |
| `secret-helper/AGENTS.md` | helper, browser, machine, one viewer file | no |

Causes: `protocol/**` and the directory globs map to every suite (`test-support/test-map.json:14-27,49-146`); `.md` files skip the fallbacks (`pick-tests.js:119-123`) but not map entries or shared-directory fan-out (`pick-tests.js:103-115`). `name-guard` is picked by an additive entry (`test-map.json:154-166`) although it scans only `.js`, `.sh` and named scripts (`machine/test/name-guard.test.js:144`), so it cannot be affected by Markdown.

## Three things that matter for this change

**1. "Selects nothing" and "run the focused checks" conflict.** Mapping prose to the tests that read it makes the picker select something, which under `lead.md:204-207` voids coverage and forces all suites. The coverage rule needs to change as well as the map: for a prose-only `X..Y`, run the named readers and keep `X`'s run.

**2. Prompt edits currently name no focused test.** `protocol/**` maps to whole suites, and verifiers skip a whole suite picked only by the picker (`protocol/app/verifier.md:57-60`). So the readers below run only inside the full run, or when a Spec or retry brief names them. Remove the full run without naming them and nothing runs them.

**3. The existing picker also misses readers.** These edits select nothing or the wrong test today:

| File | Real reader |
|---|---|
| `protocol/app/*.md`, `protocol/templates/PLAN.md` | `viewer/test/protocol-rules.test.js:8-9,77-78,319` (pins phrases) |
| `protocol/app/` role files | `machine/test/service.test.js:1138-1189`, `package.test.js:129-130`, `assistant.test.js:102-109` (prompt assembly; wording edits are unlikely to break them) |
| `protocol/sensitivity.md` | `sensitivity/test/run.sh:242-313` (pins phrases in the landed block) |
| `CONTRIBUTING.md`, root `AGENTS.md` | `viewer/test/protocol-rules.test.js:188-193`; picker selects nothing |
| `machine/API.md` | `machine/test/hook-timing-lookup.test.js:10-21` **executes its code blocks**; picker selects only name-guard |
| `docs/plans/{easy-tools,theme-options,edit-thread-stub,project-lead,personal-assistant,mockup-gallery}/PLAN.md` | `viewer/test/app-agreed-mockups.test.js:7`; picker selects nothing |
| `docs/plans/auto-group-threads/artifacts/*.html` | `viewer/test/app-new-thread.spec.js:494`; picker selects `browser.spec.js` |
| `docs/plans/{kimi-code,openrouter-harness}/samples/**` | mapped correctly (`test-map.json:28-42`) |

So "prose" is not a file extension: some Markdown is a prompt, a test fixture, or runnable code.

## Where evidence lives, and restarts

| Evidence | Where | Survives a restart? |
|---|---|---|
| Runner result | `<log-dir>/summary.txt`: `commit <sha>` and one exit line per suite (`test-support/full-run.sh:159-161`), in scratch outside the repo | not guaranteed |
| Sub-lead's passing run | pasted into `COMPLETION.md` and committed (`sub-lead.md:363-364`) | yes |
| Lead's own run (small fix, after-done, repair) | scratch and context; `baseline.txt` beside it, baseline failures repeated in the done note (`lead.md:191-195`) | **no durable record required** |
| Failed run's commit and retry commands | `REMEDIATION-N.md` (`sub-lead.md:41-44,368-370`) | yes |
| Verifier pass | the verifier's `COMMIT:` line or the build `result`; `done.verified` is only a boolean (`lead.md:1087-1096`) | the card does, with no full-run commit |

No rule tells a restarted agent where to find the covered commit. `sub-lead.md:49-50` says "if required and not yet covered" without naming a source; lead restart text speaks only of a "passing check result in your context" (`lead.md:1162`). `done.verified` is not evidence of a full run: its three conditions are about the verifier (`lead.md:1087-1096`). Reuse after a restart therefore works from `COMPLETION.md` for planned builds, and otherwise has nothing reliable to read.

The `verified` rule does not block reuse: it needs a passing verifier on the done head (or only `docs/plans/` after it), not a full run on that head.

## Wording that states the current rule

`AGENTS.md:83-93` ("one full run covers each pushed commit"), `CONTRIBUTING.md` Validation, `protocol/app/repo-law.md:24-29`, `protocol/app/lead.md:184-215`, `protocol/app/sub-lead.md:353-366`, `docs/guide/review-and-verification.md:15`. Editing `protocol/` for this feature itself selects all suites. Role-file edits reach only newly started sessions (`CONTRIBUTING.md`, Installation and generated files).

## Existing targeted tests

- `test-support/test/pick-tests.test.js:34` (unmapped docs and Markdown select nothing), `:35` (mapped docs fixture), `:38-71` (real readers, including `protocol/sensitivity.md` -> sensitivity), `:88` (additive entries), `:91-124` (map entries are not stale).
- `viewer/test/protocol-rules.test.js:188-206` (full-only scope; full run after verifiers). I found no test of the "covered" sentence.
- `test-support/test/full-run.test.js` covers the runner, not reuse.

Commands: `node --test test-support/test/pick-tests.test.js viewer/test/protocol-rules.test.js` (through `test-support/supervised-run.js`).

## Not looked at

No tests or full runs were executed. Test readers were found by text search, so a computed path or a server-side read could be missed. Not checked: other projects' pickers, `protocol/app/coordinator.md` beyond a search (no full-run text), temp cleanup timing for scratch logs, how COMPLETION.md files in past threads actually recorded summaries, and runtime timings.
