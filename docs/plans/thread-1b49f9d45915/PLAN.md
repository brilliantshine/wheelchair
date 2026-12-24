---
slug: thread-1b49f9d45915
status: verifying
created: 2026-12-23
---

# Catch regressions across Wheelchair components

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and keep updater-specific compatibility enforcement, rollback D2, and backoff D3 in stub 1cf1b14f8e3f. | The general safeguards span mapping, review, and verification. | user |
| 2 | Resolve this map's unchecked areas by limiting the version regression to the Claude and Kimi observation-to-launch seam, using representative launch rollback evidence, and tracing the current Mechanics path. | The Spec depends on the affected connectors and current gate ownership. Every connector parser, every rollback injection point, and the full historical review record are outside that dependency. | defaulted |
| 3 | Prove each changed handoff the Spec relies on. Use controlled backpressure with valid messages when the route bounds message size. | One real hop can mask a mocked one, and a test must respect the production payload contract. | review-round-1 |
| 4 | Include the current Kimi status-to-scheduler contract alongside the connector launch tests. The updater stub owns completing the install-to-launch integration and can reuse these checks. | Exercise both observed failures using the current production consumers while keeping updater redesign in the separate thread. | review-round-1 |
| 5 | Check every relied-on changed handoff, including those omitted from Validation. Hold the test reader until the second reply reaches the blocked runner. | Close the missing-evidence case and prove the outbound queue is exercised. | review-round-2 |

## Spec

**Owners**

- `protocol/app/mapper.md` owns identifying downstream consumers and gates. `protocol/templates/MAP.md` exposes the evidence under its existing flow and Not checked sections.
- `protocol/app/lead.md` owns resolving Spec-relevant mapping gaps in the existing pre-review planning check.
- `protocol/app/reviewer.md` owns the Mechanics questions about cross-boundary evidence and default-on automation. `protocol/app/realism.md` owns when evidence may go to Check Once Built.
- `protocol/testing.md` owns the two test design rules. `protocol/app/worker.md` and `protocol/app/verifier.md` point to it from existing test judgment.
- Owning machine tests exercise behavior. The existing viewer protocol test guards rule placement and handoff. The picker owns explicit test-reader mappings.

**Mapping and lead planning**

1. Extend the existing flow trace when a change mutates shared runtime or external state, including executable versions, settings or status, refs and worktrees, or IPC payload sizes. Record which readers consume the changed state, the gates that can reject or misread it, and source evidence. Search references first. Use Graphify where it adds blast-radius evidence and confirm the result in source. Use the existing Not checked section for untraced dependencies. This catches consumers absent from a map that otherwise looks complete, such as launch compatibility after replacing a binary.
2. In the existing lead transition to review, resolve each unchecked item the Spec relies on by tracing it, removing the dependency, or recording an evidence-backed resolution in the Decision Log and Spec as applicable. Missing design facts stay open. Only built-code evidence for settled behavior can use Check Once Built. Repeat the existing planning check when a revision adds a new dependency. This prevents a named mapping gap from being mistaken for a settled assumption.

**Mechanics review**

3. Require a concrete scenario and observable result for every changed handoff between components or processes that the Spec relies on, feeding the real producer's effect into the real consumer. During Mechanics review, flag any such handoff missing a qualifying test or eligible Check Once Built row, including handoffs entirely absent from Validation. Use the lightest proving layer. Fixtures may control adjacent external dependencies, including time or a CLI binary. A test plan can commit to an automated check. Use the existing Check Once Built path only for settled behavior whose evidence genuinely requires the build. Keep the Mechanics prompt in reviewer.md and the disposition rule in realism.md. This catches locally passing tests whose doubles agree while the real components disagree.
4. For default-on background automation affected by changes in the real environment, flag missing compatibility evidence or a missing documented failure and recovery path. The Spec should identify what protects normal use and what happens on incompatibility, including rollback or another recoverable outcome when applicable. This is a design finding when behavior is missing. This prevents automatic changes from silently breaking an existing workflow.

**Test design**

5. When the changed path allocates an external resource and can fail before completion, test an injected failure after allocation. Assert owned artifacts are cleaned up or safely retained for retry, existing state is preserved, and retry succeeds through the same path under normal conditions. Check sibling paths that perform the same allocation for cleanup parity and reuse existing coverage where it proves it. This prevents failed starts from leaking branches and blocking retries.
6. When a change raises payload limits or adds concurrency over a stream, pipe, or socket, exercise at least two overlapping payloads each larger than 64 KiB and large enough to exceed the relevant buffer when the contract supports that size. For bounded routes, send valid overlapping payloads and force pressure with a controlled receive buffer or paced reader, keeping both calls in flight through the real boundary. Use the real transport with a controlled reader or equivalent deterministic pressure and assert complete delivery and continued usability. This catches backpressure being treated as a fatal process error. In existing worker and verifier test judgment, name the triggering changes (fallible allocation, raised payload limits, or added stream concurrency) and point to the authoritative rules. Update the testing standard’s opening to include choosing coverage for these changes.

**Validation**

- Extend existing machine fixtures to cover Claude and Kimi from observed installed version to real native launch acceptance. Use controlled executable/version output and version refresh, including the Kimi cache transition. Use Claude 2.1.348 → 2.1.357 and Kimi 2.10.1 → 2.11.0 so the old exact pins fail. Drive the affected session or connector path using existing fixture seams and assert the refreshed version reaches and is accepted by the actual native consumer. A fixture need not install a CLI or call the network. Share the invariant across connectors where the existing fixtures allow it cleanly. Also extend the owning scheduler case in `viewer/test/app-harnesses.test.js`: supply real machine status output under a controlled Kimi probe, once pending and once settled. Stub the install job response, and assert the scheduler leaves the job pending until it can record the refreshed `version_after`. The scheduler case can reuse the controlled version fixture or the existing hub-to-machine test setup.
- Strengthen the single-repo rollback case in `machine/test/service.test.js` to prove an allocated branch is cleaned up on a failed native launch and retry succeeds on the same native path. Confirm existing multi-repo coverage proves parity. Extend the parallel large-reply case in `machine/test/native-runner.test.js` with a controlled child reader. Keep it paused while the first reply blocks stdin. Confirm the runner handles the second reply while stdin is still blocked, then resume the reader. Use deterministic fixture signals or write instrumentation with the actual child pipe, keeping the test independent of a fixed sleep. Check both distinct payloads exactly and prove a subsequent turn succeeds on the same runner.
- Audit `protocol/app/`, the affected templates, and `viewer/test/protocol-rules.test.js`. Extend its existing handoff/ownership checks only where losing a pointer or authoritative clause would silently drop the behavior. Review the actual text against the incident examples since text assertions only guard presence and handoff. Add narrow explicit picker reader edges for any newly asserted protocol file the existing reader entries miss, and verify the picker selects the owning suite.
- Run `npm --prefix viewer test -- test/protocol-rules.test.js test/app-harnesses.test.js`. Run `bash machine/test/run.sh machine/test/service.test.js machine/test/kimi.test.js machine/test/native-providers.test.js machine/test/multi-repo-workspace.test.js machine/test/native-runner.test.js`. Add the targeted command for any different owning fixture selected during implementation. If the test map changes, run `node test-support/pick-tests.js --base <base> --head <candidate> --json` and run the reuse query on a prose-only comparison whose base already contains the new reader edge. Assert it selects `viewer/test/protocol-rules.test.js` for each new reader path.

### How evidence moves through the existing checks

```mermaid
flowchart TD
  MAP[Find who reads the changed state] --> LEAD[Resolve unknowns the plan relies on]
  LEAD --> REVIEW[Require evidence from real producer to real consumer]
  REVIEW --> BUILD[Exercise cleanup, retry, and large concurrent replies]
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** Claude / Opus (Intent); GPT / GPT-6.2-sol (Mechanics); cross-family: yes.

**Input:** `2b2d82e0ebc8730719743199b7efb361004cabc6`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Kimi status-to-scheduler completion was outside validation. | upheld | Check pending and settled real machine status against scheduler completion. |
| Intent | minor | Module contract wording could flag ordinary unit mocks. | upheld | Scope the check to changed component or process handoffs used by the Spec. |
| Intent | minor | Testing pointers omit triggers and the standard's opening omits this use. | upheld | Name the triggers and update the opening. |
| Mechanics | blocking | One real hop can hide another mocked handoff. | upheld | Require evidence for each relevant handoff that lacks it. |
| Mechanics | major | Per-message limits can make the large-payload test impossible. | upheld | Use valid overlapping messages and induce pressure deterministically on bounded routes. |
| Mechanics | minor | Version fixture could pass with the old pins. | upheld | Name before and after versions for both connectors. |
| Mechanics | minor | Existing large-reply fixture lacks forced pressure, exact delivery, and continued use. | upheld | Add those assertions to the owning fixture. |
| Mechanics | minor | Reuse query cannot validate the reader on a diff that includes the map file. | upheld | Check a prose-only diff whose base already includes the map. |

### Round 2 — 2026-12-23

**Lanes:** Claude / Opus (Intent); GPT / GPT-6.2-sol (Mechanics); cross-family: yes.

**Input:** `d103d50c13685bb7c7ed56d85f3eef6f9e604d2c`. **Outcome:** unclean.

**Changed since Round 1:** Require evidence per affected handoff. Cover bounded routes, name test-rule triggers, specify observed version and scheduler evidence, force streaming pressure, and validate picker reuse with a prose-only comparison.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | The trigger misses handoffs with no listed validation at all. | upheld | Require a real check or eligible carry row for each handoff regardless of what is listed. |
| Mechanics | minor | A paused reader can resume before the second reply exercises the queue. | upheld | Hold the reader until the second reply is queued behind the blocked write. |

### Round 3 — 2026-12-23

**Lanes:** Claude / Opus (Intent); GPT / GPT-6.2-sol (Mechanics); cross-family: yes.

**Input:** `4d71b7e5f706024af580617d51eb9e90f9c8b388`. **Outcome:** clean.

**Changed since Round 2:** Review each changed handoff even when Validation omits it. Keep the child reader paused until the runner handles the second reply under pressure.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Write the mapping, lead, review and test design rules in their owners, with triggered pointers (Spec 1-6) | `protocol/` | standard, gpt-6.1-terra | wc-1b49f9d45915-worker-4 | protocol-rules test | done |
| T2 | Prove failed-start cleanup with a retry on the same native path, and confirm multi-repo parity | `machine/test/service.test.js`, `machine/test/multi-repo-workspace.test.js` | standard, gpt-6.1-terra, effort high (first attempt quit) | wc-1b49f9d45915-worker-5 | those two machine test files | done |
| T3 | Prove a refreshed Claude or Kimi version reaches native launch | `machine/test/native-providers.test.js`, `machine/test/kimi.test.js` | standard, gpt-6.1-terra, effort high (first attempt quit) | wc-1b49f9d45915-worker-6 | those two machine test files | done |
| T4 | Guard the new rules and their handoffs in the protocol test, add picker reader edges, and update guide source references | `viewer/test/protocol-rules.test.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `docs/guide/` | standard, gpt-6.1-terra, effort high (split from T1) | wc-1b49f9d45915-worker-9 | protocol-rules test, picker and reuse query | done |
| T5 | Prove large parallel replies are queued and delivered whole while the child's pipe is blocked | `machine/test/native-runner.test.js` | standard, gpt-6.1-terra, effort high (split from T2) | wc-1b49f9d45915-worker-10 | native-runner test | done |
| T6 | Prove real Kimi status, pending then settled, reaches the update scheduler | `viewer/test/app-harnesses.test.js` | standard, gpt-6.1-terra, effort high (split from T3) | wc-1b49f9d45915-worker-8 | app-harnesses test | done |

## Log

- Ready check preparation: hub and machine answered session listing. Codex preflight passed. The approval card checks active provider readiness and the deployed machine version against the hub.
- 2026-12-23 — Build started under approval d19bf4d2-4a45-ce5f-db6b-06d537ee3d9f at 2964f0ab6. Decomposed the Spec into T1, T2 and T3 with disjoint files.
- 2026-12-23 — T1 attempt 1 (wc-1b49f9d45915-worker) returned without changing a file or naming an obstacle. Rewrote the brief with settled wording, moved its tests, picker edges and guide references to T4, and started a fresh session at the same tier and effort.
- 2026-12-23 — The first T2 and T3 sessions (worker-2, worker-3) did the same. Their transcripts show a few reads, then a blocked result with no failing command. Split them into T2, T5, T3 and T6, one test each, wrote the fixture design into the briefs, and raised effort from medium to high.
- 2026-12-23 — T1 accepted (band: self): the diff matches the settled wording in its nine files, and the protocol test passed 86 of 86 on the merged tree. The worker reported no choices of its own, and the diff shows none.
- 2026-12-23 — T5 attempt 1 (worker-7) stopped after two startup failures. The cause was a syntax error in the test's generated preload script, hidden because the runner discards stderr, plus a dropped connector property. Confirmed the corrected patch in a scratch clone, where it passes and fails under both deliberate breaks, and gave it to a fresh session (worker-10) at the same tier and effort.
- 2026-12-23 — This session has no helper tool for the scout, so scout-band diffs below were read by the sub-lead under the no-scout fallback.
- 2026-12-23 — T2 accepted (band: scout): 186 of 186 passed in the two files on the merged tree. Multi-repo parity is already proved at `machine/test/multi-repo-workspace.test.js:62` and `:95`, so that file is unchanged.
- 2026-12-23 — Choice: T2, `machine/test/service.test.js`: the ready proof is a settled turn with the owner's process running, because the fake completes the first turn at once.
- 2026-12-23 — Choice: T2, `machine/test/service.test.js`: a private fixture bin, so shared fake executables stay unchanged.
- 2026-12-23 — T3 accepted (band: scout): 75 of 75 passed in the two files. Both cases fail with a 422 at the second launch when versions must match exactly.
- 2026-12-23 — Choice: T3, `machine/test/native-providers.test.js`: separate thread ids for the two launches, so branch reuse cannot affect the version check.
- 2026-12-23 — Choice: T3, `machine/test/native-providers.test.js`: idle or settled both count as ready, because the first turn may finish before inspection.
- 2026-12-23 — Choice: T3, `machine/test/native-providers.test.js`: a real `/bin/sh` in the isolated PATH, because the fixture's shell shim cannot resolve Kimi.
- 2026-12-23 — T6 accepted (band: scout): 40 of 40 passed in the file. The test fails when the scheduler's pending guard is removed.
- 2026-12-23 — Choice: T6, `viewer/test/app-harnesses.test.js`: the fake executable sits under the real managed prefix, so no status field is overlaid.
- 2026-12-23 — T4 accepted (band: scout): 133 of 133 viewer tests and 23 of 23 picker tests passed on the merged tree. A separate script checked 1,323 guide references and found none wrong.
- 2026-12-23 — Choice: T4, `viewer/test/protocol-rules.test.js`: each check is scoped to its owning section, with separate break tests for each MAP prompt and each coverage rule.
- 2026-12-23 — Choice: T4, `docs/guide/`: a line that gained text was matched by its unchanged start.
- 2026-12-23 — Choice: T4, break tests ran in an isolated copy, because the brief forbade editing `protocol/`.
- 2026-12-23 — T5 accepted (band: scout): the diff holds the child's stdin closed until both replies are handled. The file passed in the merged machine run, 357 of 357 across five files.
- 2026-12-23 — Choice: T5, `machine/test/native-runner.test.js`: the file's existing five-second deadline covers both the evidence and completion waits.
- 2026-12-23 — Integrated Spec validation passed at 4b758ea09. Verification attempt 1 starts.
- 2026-12-23 — Verification attempt 1 passed on c2d66b0a8 with no gaps and no rare paths.
- 2026-12-23 — Full run on c2d66b0a8: eight suites passed; `viewer-browser` failed one Firefox test, `viewer/test/app-mockups.spec.js:1276`. The same test fails with the same error on main (720fea1c3) when the CPU is busy, 6 of 160 runs, so the commit is covered.
