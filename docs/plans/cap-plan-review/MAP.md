# Map: plan review workflow (`cap-plan-review`)

Existing maps (`docs/maps/app-review-progress.md`, `docs/maps/realism-review-verification.md`) were checked against `origin/main` (`c4fa550ddff82ebe1ac9c07138a3d6183708d784`) and have substantial diffs in `lead.md`, `reviewer.md`, `sub-lead.md`, `cards.md`, and `card.js`, so this map reads the current files directly.

## Flow

1. **Enter review**: When the last planning question is settled, the lead sets `status: ready-for-review` in `PLAN.md` (`protocol/app/lead.md:320`, `1295`).
2. **Start round N**: The lead reads `review_families` from `wc.js session list` (`both` starts 2 single-lens reviewers with `--provider claude` and `--not-provider <that provider>`; a single family starts 1 dual-lens reviewer) and runs `wc.js session start --role reviewer --round <N>` (`protocol/app/lead.md:377-395`). Round 1 scopes the whole Spec; Round 2+ writes a `Changed since Round N-1` list in `PLAN.md` and scopes changes in depth plus one whole-Spec coherence pass (`protocol/app/lead.md:393-395`, `protocol/app/reviewer.md:39-41`, `protocol/templates/PLAN.md:91-93`). The lead posts `progress` (`stage: review`, `pass: N`, `phase: checking`) (`protocol/app/lead.md:406-407`).
3. **Reviewer report**: Each reviewer reads `IDEA.md`, `PLAN.md`, and source, applies `realism.md` (flagging `Rare path:` or `Check once built:`), and returns one-line `SEVERITY: ... — LENS: ...` findings or `No findings.` (`protocol/app/reviewer.md:22-89`, `protocol/app/realism.md:27-31`). Dead or `BLOCKED:` reviewers do not count and are not triaged; they keep round number `N` and restart (`protocol/app/lead.md:408-409`, `486-487`).
4. **Triage and accounting**: The lead records every finding in `PLAN.md`'s `Review Rounds` table with a verdict (`upheld`, `downgraded`, `declined`, `accepted-risk`, `check-once-built`, `user-decision`) (`protocol/app/lead.md:411-421`, `protocol/templates/PLAN.md:95-100`).
   - `check-once-built` adds a row to `## Check Once Built` (creating the section if absent), is not counted in `found`/`fixed`, does not block a clean round, and is settled for later rounds (`protocol/app/lead.md:420`, `443-446`; `protocol/app/reviewer.md:63-66`).
   - `Rare path:` findings go to `## Accepted Risks` without asking the user (`protocol/app/realism.md:21-23`, `protocol/app/lead.md:452-455`).
   - In lighter modes (`two-part`, `proof-of-concept`), hardening findings move to `## Deferred` and do not block a clean round (`protocol/app/lead.md:397-404`).
   - `progress` moves to `phase: fixing` (`found`, `fixed`) while resolving counted findings, with `choice_waiting: true` while a `question` or `needs` card waits (`protocol/app/lead.md:439-450`).
5. **Budget, split, and re-entry**: A round is clean when triage upholds no `blocking` or `major` Spec finding and no `user-decision` is open (`protocol/app/lead.md:402-404`, `481-482`). Three unclean triaged rounds since the user's last decision post a `needs` card ("Keep going" resets the budget; "Talk about it" puts the fork in a `question` card, and settling it resets the budget) (`protocol/app/lead.md:482-488`, `protocol/app/cards-lead.md:144-149`). A 3-round single-area stall offers a `question` card to split it off; "Keep it here" also resets the budget (`protocol/app/lead.md:461-479`). There is no total-round cap. Approval `talk about:`, post-approval mode/pull-back changes, or mockup changes can also return `PLAN.md` to `ready-for-review` and re-enter step 5 without resetting round numbers (`protocol/app/lead.md:368-373`, `407-408`, `511-515`, `1148-1155`).
6. **Approval and Ready check**: On a clean round, the lead posts `progress` (`phase: clean`), draws/refreshes the Mermaid diagram, sets `status: approved`, commits, runs the Ready check, and posts one pinned `approval` card (`protocol/app/lead.md:439-441`, `493-504`; `protocol/app/cards-lead.md:79-94`).
7. **Build and Check Once Built handoff**: On `[card <id>] start building`, the sub-lead sets `status: implementing` and runs tasks (`protocol/app/lead.md:521-532`). At verification:
   - `full`: sub-lead sets `status: verifying` and includes `Accepted Risks` and `Check Once Built` in every verifier brief (`protocol/app/sub-lead.md:290`, `301`). Verifiers check each row (unless already in `Accepted Risks` or `Deferred`) and report confirmed problems as `GAP: Check once built #<n>` (`protocol/app/verifier.md:179-182`).
   - `quick`: sub-lead starts one verifier with `Quick verification` and the same `Accepted Risks` and `Check Once Built` tables in its brief (`protocol/app/sub-lead.md:270-276`).
   - `skip`: sub-lead leaves `PLAN.md` at `status: implementing`, starts no verifier, and reports `Verification skipped` (`protocol/app/sub-lead.md:264-268`); `Check Once Built` rows are never checked by a verifier.

```text
planning (last question settled)
  |
  v  status: ready-for-review
Round N: session start --role reviewer --round N + progress(review, N, checking)
  |
  +-- dead / BLOCKED reviewer --> restart same N (not triaged, not counted)
  |
  v  findings
Lead triage -> Review Rounds table
  |-- check-once-built ---------> ## Check Once Built (uncounted; checked at build)
  |-- rare path ----------------> ## Accepted Risks (uncounted)
  |-- lighter-mode hardening ---> ## Deferred (uncounted)
  |-- counted findings ---------> progress(fixing, found/fixed) -> fix Spec / question
  |
  +-- unclean & 3 rounds since last user decision --> needs ("Keep going" resets budget)
  |
  +-- clean round --> progress(clean) -> status: approved -> Ready check -> approval card
                                                                              |
                                          talk about / pull-back / mockup <---+
                                                                              |
                                          start building ---------------------+
                                                                              v
                                                                    sub-lead (build)
                                                                      |-- full/quick: verifier checks Check Once Built
                                                                      +-- skip: no verifier runs
```

## Key details for `cap-plan-review`

- **Question card for move-to-build**: An existing `question` card (`protocol/app/cards-lead.md:54-77`, `viewer/app/card.js:132-147`) can carry a move-to-build choice (2–4 options, `doc: "PLAN.md"`, plus free-text `answered: <text>`) with zero viewer changes. When the user picks "move to build", the hub delivers `[card <id>] picked: <option label>` to the lead (`viewer/app/threads.js:959,984`), which then runs step 6 (`status: approved`, Ready check, `approval` card). A `question` card cannot *replace* the `approval` card without viewer changes, because `start-building` and `recheck` require `card.kind === 'approval'` (`viewer/app/threads.js:919,926`) and `handoff.js:170`, `chat.js:91`, and `packages.js:15` all check `approval` with `answered_action === 'start-building'`.
- **Restart accounting**: A restarted lead has only `IDEA.md`, `PLAN.md`, and `cards`/`recent_messages` from `[wc:context restart]` (`protocol/app/lead.md:104-106`, `1189-1191`). If reviewers are still running on restart, the lead stops them, discards their reports, and restarts the same round number without counting the interrupted round (`protocol/app/lead.md:1220-1223`). Any total-round cap or user override must be readable from `PLAN.md` (`Review Rounds` / `Decision Log` / `Log`) and cards, not lead memory.
- **Runtime evasion paths**:
  - `viewer/app/sessions.js:1489,1516` only checks that `--round`, if passed, is an integer `>= 1` on `reviewer`. It does not require `--round`, enforce a maximum round number, check `PLAN.md`'s `Review Rounds` count or `status:`, or inspect the reviewer `brief` for diff-only scope.
  - `viewer/app/card.js:164` allows any `progress.pass >= 1` with no upper bound, and `viewer/app/cards.js` does not gate `approval` or `needs` on `Review Rounds` state.
  - Protocol-only caps can therefore be bypassed if a lead omits `--round`, passes `--round` > cap, resets round numbers in `PLAN.md`, or keeps looping via `needs` ("Keep going") / post-approval `talk about:` unless either runtime checks or `PLAN.md`-grounded accounting are added.
- **Legacy plan compatibility**: Across `docs/plans/`, 174 of 175 plan directories have `## Review Rounds`, while only 96 have `## Check Once Built` (79 lack it). `protocol/app/lead.md:420` already handles missing `## Check Once Built` by creating the table on demand. Legacy plans reopened after approval may already have `>= 6–9` rounds in `Review Rounds`, so cap checks should handle plans already at or above the cap.
- **Protocol tests**: `viewer/test/protocol-rules.test.js:12-107,158-206` asserts specific structural and phrasing invariants across `lead.md`, `reviewer.md`, `realism.md`, `sub-lead.md`, `verifier.md`, `cards.md`, and `cards-lead.md` (none currently assert review round budgets or `Check Once Built` wording).

## What I did not look at

- Individual historical `PLAN.md` files inside `docs/plans/` (including `durable-lead-message-delivery`, which is not in this worktree).
- `viewer/pages/thread.js` rendering internals beyond confirming `stage === 'review'` labels and `protocol/app/cards.md` contract alignment.
- Live execution of a review or verification run.
