# Remediation 3 — Legacy follow-up and command-card rules

Commit checked: `4fa4216285673fcdfffc8858ac6c424c40397482`.

The independent verifier passed the required Kimi, package restart, same-head failed publication, and rejected-retry cases. The remote plan and away-member fixes both passed their second-attempt rechecks. Direct implementation uses the authorization on card `0a539988-ff2f-4e97-98bc-5d16b55f9a83`.

## Verifier gaps

GAP: Legacy Archive dispatch — The final gate protects `POST /v1/archive`, but its follow-up aside cancellations bypass the gate. With the first cancellation reply held, confirmed Archive committed and returned `202`. The legacy handler then sent a second `DELETE /v1/aside-turns/:id` and returned its original result while confirmed cleanup was pending. [Dispatch loop](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-3/viewer/app/threads.js:824) · [Failing probe](/tmp/wc-1000/e7380520d52f/wc-scratch-gE8Bo5/legacy-aside-probe.log)

GAP: repo law CONTRIBUTING.md:18 — The canonical command-card rules still say a running or freshly starting command prevents Archive. That refusal applies to legacy Archive. Confirmed Archive admits the thread and settles the command during cleanup. [Command-card rule](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-85af66abfc18-verifier-3/protocol/app/cards-lead.md:466)

## T11 — Second attempt on legacy dispatch

Gate every follow-up aside cancellation on the same Archive admission as the initial machine call. Prepare its transport before the short check. If confirmed Archive wins while a legacy reply is pending, its result takes priority, including if the reply was the last one. Serialize the existing local legacy writes and terminal result with the same admission. Keep I/O to the machine outside the admission wait. The focused real-hub regression holds a first or last legacy aside reply across confirmed admission and checks the exact operation and retained aside custody.

A recurrence of this legacy dispatch gap must go to the lead under the two-attempt rule.

## T13 — First attempt on the canonical command-card rule

State the command refusal for legacy Archive in `protocol/app/cards-lead.md`. The user-confirmed route commits Archive, then stops or settles admitted commands before releasing preservation. Update the guide's moved source references.

## Validation

Rerun the three exact Spec commands. Run the focused hub, Archive, transport, command-card, and protocol tests, and a fresh independent verification attempt on the integrated commit. Run all repository suites after a clean independent verdict.
