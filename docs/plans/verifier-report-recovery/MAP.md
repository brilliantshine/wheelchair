# Verifier report recovery map

Checked against `4389511c047d2e38f07c82f54c127a07ebd4711b`; parent merged at `3d1468b56`. Existing maps `comparison-evidence.md`, `machine-hub-delivery-spools.md` and `agent-review-records.md` have changed covered files since their recorded commits; the relevant paths below were rechecked, not their whole coverage.

```text
legacy Codex Stop -> bind session / rollout -> machine event spool -> durable hub completion
                         | missing or unreadable                |
                    currently lost or unproven        report text -> select exact slot
                                                               |
                                                   pending registration -> machine journal
                                                               |
                                                   receipt -> eligible publication
                         unresolved -> authorized replacement -> fresh verifier result
```

## Stop and completion

A first legacy Codex Stop binds `codex_thread_id` only if its first input begins `[wc:role]` and supplies a thread ID; lookup searches that account's sessions by ID. If no rollout is found, the code deletes the ID and returns ignored. An already bound Stop rejects a different thread ID, but a missing file or empty/unreadable rollout returns an empty result, not a proven completion (`connectors/codex/machine.js:14`, `:290`, `:502`). This is two distinct failure paths, including an unreadable file already bound; a checkout match cannot repair identity. The hook handler applies launch, pane and suppression checks and currently propagates ignored; the existing deferred branch is for enrolled lead-input preparation, not this verifier condition (`machine/service.js:4642`, `:4775`).

Raw events have a durable delivery ID; drain prepares them again, leaves a deferred file in place and skips it for that pass, while ignored events are rejected. The parent scheduler uses per-owner heads, bounded concurrency and skips deferred heads, providing a restartable custody mechanism but not yet the Codex verifier deferral (`machine/service.js:4352`, `:4409`, `:4450`, `:4540`). A safe change needs custody before acknowledging, preserve original launch/pane/source and delivery identities, and recheck them on replay; waiting cannot advance completion or bypass suppression and archive/prompt fences. Do not turn an invalid or stale Stop into retryable evidence (`machine/service.js:4642`, `:4721`, `:4791`).

Hub event intake runs under the thread lock; completion and delivered IDs are saved and duplicate IDs short-circuit (`viewer/app/hub.js:385`, `viewer/app/sessions.js:2631`, `:3059`, `:3102`). The parent did **not** move report reads out of intake: `deliverReport` can wait four seconds for transcript I/O, and no text means no report (`viewer/app/sessions.js:1141`). A durable unresolved extraction must be saved with the accepted completion before acknowledgment; replaying an already acknowledged event alone cannot recover it. Keep selection separate from later journal transfer.

## Evidence boundaries

Codex source JSONL provides `task_started`, `turn_context`, `task_complete` and sometimes turn IDs; the connector's model evidence uses explicit ID or a tightly constrained fresh window, while its report reader ignores the payload and returns the last assistant message in the whole supplied transcript (`connectors/codex/machine.js:317`, `connectors/codex/hub.js:86`, `:126`, `:194`). A later answer can therefore be mistaken for the original. A recovered report needs a positively identified original turn or independently verified bounded segment; absent that proof, unresolved is the accurate state, not PASS, FAIL, or BLOCKED.

The machine serializes transcript copies, copies only complete JSONL lines, redacts each line and removes duplicate lines before appending. Its `transcript_source.offset` is a source byte offset; the public copy has different byte positions and can lose duplicate boundary records (`machine/service.js:4212`, `:4231`, `:4235`, `:4258`, `:4281`). Copy range generation proofs establish append continuity of the *copy*, not source-turn identity (`machine/service.js:4290`). Resolve source boundaries at the machine or use a proven mapping; never apply source offsets directly to the copy. Structured Stop has a separate exact observation/terminal validation path (`connectors/codex/stop-evidence.js`).

## Selection, replacement and ownership

For planned comparison verifiers, `selectVerifier` reserves a result and queues a private registration with report text; reservation checks current run, approval, revision, machine, round, slot and latest child, and deduplicates the selected event. Background transfer to the machine is independent; an exact accepted receipt marks registration accepted (`viewer/app/comparison-workflow.js:75`, `viewer/app/comparison-results.js:15`, `:48`, `viewer/app/sessions.js:4169`). Machine intake validates the reporter and latest replacement chain; its journal records private evidence and rejects abandoned attempts (`machine/lib/comparison-runtime.js:24`, `:35`, `:127`, `machine/lib/comparison-custody.js:126`, `:266`). Publication additionally requires a sealed round and exact eligible cohort (`viewer/app/comparison-results.js:62`). A late report for a replaced child cannot simply become the current result.

The hub owns active build, round, slot, child, completion and private registration state; the machine owns session/source identity, raw spools and comparison journal/capture custody (`viewer/app/comparison-rounds.js:20`, `machine/AGENTS.md:5`). Current replacement requires the active build sub-lead, same run and round, an unsealed slot, a fresh child explicitly naming its predecessor, and authoritative prior status/outcome `blocked` (`viewer/app/comparison-rounds.js:20`, `:52`, `viewer/app/comparison-workflow.js:25`). A missing report sets neither blocked status nor outcome; inventing one would change the meaning of a verifier's verdict. A new authorized unresolved-recovery transition must retain the prior completion, source evidence and child identity, fence races with late selection and journal abandonment, and leave the replacement subject to normal roster, revision, publication and verification gates. Existing close-attempt logic abandons retired attempts, so preservation must be explicit rather than assumed (`viewer/app/sessions.js:4134`, `machine/lib/comparison-custody.js:255`). The build still needs valid verifier results and coverage before PASS (`protocol/app/sub-lead.md:318`, `:372`, `:387`).

## Incident and shared boundary

The saved Mockups evidence records two resend inputs at 07:09:16 and 07:16:02 and FAIL outputs at 07:10:06 and 07:16:47; neither reached comparison intake, and the saved registry row lacked both source identifiers. Why is unknown. The T2 launch took 93 seconds and its failing hop is unknown; no evidence connects that timeout to report loss (`docs/plans/delivery-resilience/PLAN.md:322`, `:326`, `docs/plans/delivery-resilience/MOCKUPS-RECOVERY.md:5`). Owners retain their live registry, worktree, captures and authorization; the parent runbook gives exact T2/T3 attempt and receipt checks (`docs/plans/delivery-resilience/MOCKUPS-RECOVERY.md:21`).

The original Spec at `d85efae2a` and Rounds 2–4 require durable local intake, exact source association, restart and an authorized unresolved replacement; the split assigns available-source ordinary reviewer/researcher/verifier extraction to `bf57f249f56e`, including first-completion reservation and source/copy offset correctness (`docs/plans/delivery-resilience/PLAN.md:130`, `:145`, `:157`, `:330`, `:346`). Coordinate shared completion work identity, exact-turn machine interface, deduplication and lifecycle with that thread; avoid two independent extractors selecting the same completion.

## Fixtures and unchecked

Use isolated machine service fixtures for a role-marker Stop with absent rollout, bound unreadable rollout, restart, mismatched pane/thread/turn, and a later unrelated answer; exercise both direct and raw-spooled custody and another thread's progress (`machine/test/service.test.js:5929`, `:5994`). Hub verifier-delivery fixtures already test selected report durability, matching receipts and closing old attempts (`viewer/test/app-comparison-verifier-delivery.test.js:23`); machine runtime tests cover authenticated journal intake, replacement and late-report refusal (`machine/test/comparison-runtime.test.js:14`, `:99`). Extend these with duplicate completion, lost acknowledgment, restart, concurrent replacement/late extraction and no fabricated verdict. Isolated real hub/machine comparison integration and temp service fixtures provide realistic boundaries (`viewer/test/app-comparison-launch-integration.test.js`, `machine/test/comparison-launch.test.js:140`).

Not checked: Mockups live state or private transcripts; every provider's report format; all archive and browser presentation paths; the other child thread's current implementation. This map establishes current boundaries, not a chosen UI or authorization design.
