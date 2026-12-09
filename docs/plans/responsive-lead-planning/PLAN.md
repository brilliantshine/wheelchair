---
slug: responsive-lead-planning
status: verifying
created: 2026-12-08
---

# Keep the lead responsive during planning

**Idea:** [IDEA.md](IDEA.md)

**Map:** [MAP.md](MAP.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Let the sub-lead do lengthy planning work. The lead understands the design and owns decisions with Collin. | Collin wants to be able to redirect work without losing the lead's understanding of what is being built. | user |
| D2 | Use Thorough. | Cover ordinary changes of direction and recovery in this thread. | user |
| D3 | Give the existing sub-lead an explicit planning assignment, started separately from a build assignment. | The app must distinguish drafting from approved implementation. A fresh build session preserves the approval boundary. | defaulted |
| D4 | Give the drafting sub-lead a disposable snapshot and return its draft to the lead as a private result. | The lead retains sole ownership of the plan, and a draft is based on a known version that the lead can check. | defaulted |
| D5 | Prioritize already waiting user input over an unstarted draft notification. Keep the notice short. | A result should not force Collin to wait for another full planning turn before the lead sees a question or correction. | defaulted |
| D6 | Overlap with eb389bd51e6a: Keep the plan as it is. Both threads will edit the lead and sub-lead guidance. The other thread covers verification and publication, including restart after a trusted build result and `status: done`. This thread covers planning and starting the build. (overlap card 23b1cffa-61bb-4908-90c8-f078d77ebe02) | The two changes concern different stages and can proceed in parallel. | user |
| D7 | Use ordinary delivery for planning results, with a recovery rule for drafts inherited on lead restart. Supersedes D5's general priority change. | Keep chat delivery changes in the separate Send scope while letting a replacement lead hear inherited corrections before adopting a draft. | review-round-1 |
| D8 | Keep the existing sub-lead role for plan drafts and retain the researcher for independent investigations. | The agreed assignment includes drafting and revising plan material. Reuse private reporting while giving the planning sub-lead its own bounded purpose. | review-round-1 |

## Spec

```mermaid
flowchart TD
    Assign[Lead hands off a planning task] --> Draft[Sub-lead drafts from the saved plan]
    Assign --> Chat[Lead stays available for questions and corrections]
    Chat -->|On a correction| Record[Lead records the change of direction]
    Draft --> Check{Does the draft still fit the agreed direction?}
    Record -->|Latest decisions| Check
    Check -->|Direction changed| Revise[Lead sets the draft aside and requests an update if needed]
    Check -->|It still fits| Adopt[Lead checks the reasoning and updates the plan]
```

### S1. Assign long planning work in the background

- Once IDEA.md is confirmed and PLAN.md exists, the lead can start a sub-lead for a bounded planning assignment. Use it for substantial option analysis, first drafts, or substantial revisions after decisions or review triage. The lead owns idea and scope confirmation, open questions, decisions, independent review, triage verdicts, the canonical Spec, and the decision to show it for approval. The lead directly handles quick decisions and small edits. After dispatch, it ends its turn when it has no immediate user-facing work, including while the sub-lead is still starting or running. The user can continue writing to the lead.
- Extend the sub-lead start operation with an explicit planning purpose and the committed input revision. The current lead may start it in `planning` or `ready-for-review`. During review it may investigate findings or propose edits on the reserved input, but adoption waits for the review rules to allow edits. Start from saved IDEA.md, MAP.md, PLAN.md, and the assignment's named references. Use the same role settings as a sub-lead and a purpose-specific starting protocol. Show the assignment under its descriptive title in Agents. An unsupported machine must refuse this purpose before launching anything. The lead can keep planning directly if a drafting assignment cannot run.
- Planning starts extend the existing attempt ID and `unanswered_start` machinery. Reserve the assignment, attempt and sub-lead slot under the thread lock, then acknowledge the saved reservation without waiting for machine provisioning. Provision outside the thread lock and apply the result under the lock only to that attempt. Persist enough launch identity to reconcile an unanswered start after hub restart. Reuse the same machine name, token and attempt when retrying an uncertain launch. An omitted in-flight session in a general listing is insufficient to free the slot. Release it only after that attempt is confirmed ended, refused, or cancelled. A confirmed failed launch persists a private failure notice for the current lead with the failed attempt and reason in the same update that records the failure. The notice follows existing lead routing and can be recovered after replacement. Preserve a stop or supersession that arrives during startup and retire the matching attempt before releasing its slot. Build and verifier starts retain their current acknowledgement behavior.
- Keep purpose and input with the session through admission, waiting, retry, and restart. The machine provisions a detached disposable snapshot using the existing verifier-checkout pattern, including the member repos for a multi-repo thread. It snapshots the named primary revision and records the member revisions at assignment admission. The assignment may inspect code and draft recommendations. It cannot dispatch child sessions, use workspace-changing app commands, emit build or review progress, or report build success. Drafting uses the disposable checkout, and canonical plan files remain lead-owned. Follow existing checkout cleanup after stop and cover partial setup failure.
- Reuse one sub-lead slot per thread. Stop any drafting session and confirm the slot is clear of live or unsettled planning starts before opening an approval card. A saved result alone does not release the slot. Serialize planning-start and approval admission in the same thread so a planning assignment cannot claim the slot after approval opens. A build uses a fresh sub-lead after Start building, with the existing build rules and evidence. A planning session, queued start, result, or stop never counts as build acceptance, build ownership, or verified build evidence. Existing sub-lead starts without a planning purpose retain their existing meaning. Apply the purpose check to role prompts, readiness and resume checks, progress and result admission, and build handoff attribution.

### S2. Return a draft and keep the lead in charge

- Use a private `result` with `task: planning`, a short one-line summary, and the existing `report` field for the suggested wording, trade-offs, and file references. A successful result has a report of at most 24 KiB as UTF-8 and identifies the saved assignment through its session. A blocked result explains what stopped it. A planning session cannot submit an implementation commit through this result. Persist the result with the assignment's purpose and input before acknowledging it. Use the existing private result routing, with a short notification carrying the result ID and a lead-only same-thread lookup of the recorded report and input. A replacement lead can retrieve the same material without the draft checkout. Exclude planning-result cards and report text from public API projections, including browser chat, and from follow-through inputs. A restart context can name the assignment and available result without including the draft text.
- Route the result notice in the existing queue order and deduplicate on result replay. Leave ordinary Send admission, queue order, and provider delivery unchanged. Handle one returned draft per notice and keep longer research and rewriting in background assignments.
- Before adopting any part of a draft, the lead reads the current idea, relevant decisions, and the report itself, and checks source evidence for design claims it relies on. Only the lead updates the actual Spec and Decision Log or asks a question. It should be able to explain the draft's effect on the user, why it fits the agreed idea, and what changes if the user redirects it. If the lead needs a fresh investigation to decide, it hands that work back to the background assignment flow and ends its turn. If the draft disagrees with the agreement, bring the conflict to the user only when a real decision is needed. Keep the draft and internal discussion out of the user's chat. The lead communicates the resulting proposal or choice in its own words through the existing workflow.

### S3. Corrections and recovery

- A correction that changes the work is recorded in the idea or decision log under the existing scope rules. Supersede an affected assignment and, if substantial drafting is still needed, request a replacement against the new input. Before accepting a result, reconcile its assignment against current plan status, relevant IDEA.md and PLAN.md content, and any pending scope decision. A result for an invalidated assignment cannot update the plan. The lead can use still-relevant factual evidence after checking it against current source. It may continue or restart an assignment for an unrelated change without discarding relevant work.
- On lead restart or succession, identify the planning assignment by its saved purpose, input, and attempt. Reattach to a live assignment, recover a saved result, or retry a lost assignment only after confirming the previous attempt ended without a usable result. Recover metadata during the restart context turn and do not adopt a draft there. Keep existing restart context and user-input ordering. A notification whose delivery is already unresolved must settle through the existing receipt path. If it arrives before inherited user input, it carries recovery information only. Persist the usable result as pending adoption independently of whether that early notice settled. Once the restart context and the last inherited user message or card answer have settled, including its turn, queue one adoption notice for that still-current result. Use the ordinary completion and queue reconciliation paths to trigger that notice even when no new chat arrives. Deduplicate per result and replacement attempt, and clear pending adoption if the assignment has been invalidated or already acted on. A late result cannot reopen a closed or superseded assignment. Losing a draft never loses a committed decision. Resume the existing mode, review, and approval rules from canonical state. A stop, archive, or handoff uses the existing child lifecycle and cannot leave a drafting checkout attached to a finished thread.

### S4. User guide and validation

- Update the shared result-card contract in `protocol/app/cards.md` for the planning task, its report, and its private projection. Preserve the existing format and behavior for other producers. Update the workflow and role guides and their index entries, and maintain affected role and code routers. Explain that the lead can answer while delegated planning runs, and continues to own the design and user decisions.
- Target the existing app session, role/card, restart, and build-handoff fixtures with `npm --prefix viewer test -- test/app-hub.test.js test/app-restart-routing.test.js test/app-follow-through-r18.test.js test/protocol-rules.test.js`. Add coverage for purpose admission, legacy-build separation, result replays, ordinary queue order, correction before result, inherited correction before adoption, restart before and after a result, and delivery guards. Run `node --test machine/test/name-guard.test.js`. Add and run `node --test machine/test/planning-sub-lead.test.js` for detached snapshot launch, purpose-specific starting instructions, and cleanup. Validate both single- and multi-repo starts in those fixtures.
- Exercise the user experience in an isolated thread with an intentionally slow planning draft. While it is running, send a question and see the lead answer before the result is released. Correct a substantive requirement before releasing a draft against the old input. The lead should explain the effect of the correction, keep the old draft out of the canonical plan, and obtain a current proposal before review. Send another question while the lead is reading a current draft. Expect the lead to answer on the first turn that handles the question, after at most one draft adoption turn, using the report and targeted source checks without rerunning the original investigation. Record the duration of the adoption turn and the message-to-reply wait. Repeat across a lead restart and verify build starts only after its own approval. This checks responsiveness and understanding in addition to queue and role mechanics.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Hold machine provisioning before a planning pane exists. A question sent during that hold reaches the lead and gets a reply before provisioning completes. | 1 |
| C2 | Restart the hub during provisioning before the planning pane registers. Recovery retains one attempt and waits for confirmed settlement before allowing a replacement. | 1 |
| C3 | Save a draft with distinctive text, stop the drafter, and restart the lead. The replacement can read the existing draft through the lead lookup, and the public chat response contains no draft text. | 1 |

## Review Rounds

### Round 1 — 2026-12-08

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `ae7a65bdf8a9096d24df27e1bf353647a6a8ddf9`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Reordering ordinary chat and card delivery stretches the agreed scope. | Upheld. IDEA.md separates Send work, and S4 only requires responsiveness during delegation. | Remove ordinary queue priority changes. |
| Intent | minor | A researcher could provide much of the proposed background support. | Upheld for missing rationale. IDEA.md expressly assigns this work to the sub-lead. The researcher contract in `protocol/app/researcher.md` is for research and comparison. | Explain the role choice and reuse private result handling. |
| Intent | minor | Detached checkouts could be excessive for a text result. | Declined. `viewer/app/sessions.js:2433` uses a shared checkout for the suggested alternative, and `connectors/codex/machine.js:495` only enforces read-only behavior in that connector. The detached checkout provides a stable input tree across launchers and ordinary concurrent plan edits. | Retain the verifier checkout mechanism. |
| Intent | minor | The experience check might miss a slow lead turn when adopting the draft. | Upheld. The original S4 scenario stops measuring at draft return. | Include a question just after draft delivery and observe the adoption turn. |
| Mechanics | major | Restart context can expose a saved draft before queued corrections are heard. | Upheld. `viewer/app/threads.js:339–340,458–464` places restart context ahead of migrated messages. | Recover assignment metadata first and defer unapplied draft adoption to an ordinary notification after inherited user input. |
| Mechanics | minor | A finished result can leave the live sub-lead slot occupied. | Upheld. `viewer/app/cards.js:698–705` marks a result finished while `viewer/app/sessions.js:2415–2416` checks whether the session is live. | Confirm that the slot is clear before approval. |
| Mechanics | minor | The shared card contract needs the new planning-result fields. | Upheld. `protocol/app/cards.md:218–223` defines the shared result contract. | Add a bounded planning-specific result variant. |
| Mechanics | minor | The test picker ties session changes to name and admission coverage. | Upheld. `test-support/test-map.json:160–165` includes the name guard fixture. | Name the targeted command in S4. |
| Mechanics | minor | Slow checkout provisioning can hold the thread lock and block chat admission. | Check once built. | C1; separate reservation from provisioning in S1. |
| Mechanics | minor | A hub restart during provisional launch can make a live attempt look dead. | Check once built. | C2; preserve the original attempt through reconciliation. |
| Mechanics | minor | A hidden result can still expose text through a browser projection. | Check once built. | C3; filter the planning result at the public API boundary. |

### Round 2 — 2026-12-08

**Lanes:** intent (Claude Opus 5.5), mechanics (GPT-6.2 Sol). Cross-family: yes.

**Input:** `9251b7932d8fa551b94293ae3bcf833f2a03fffc`. **Outcome:** clean.

**Changed since Round 1:** S1 separates launch reservation from provisioning and confirms slot release before approval. S2 preserves normal queue order and explicitly keeps drafts private. S3 waits for inherited user input before applying a draft. S4 adds targeted tests, shared card documentation, and an observation of the draft adoption turn.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Draft adoption validation records timing without a passing outcome. | Upheld. S4 had no assertion about the first user turn or repeated research. | Check the first reply after delivery using the report and targeted source checks. |
| Intent | minor | Startup reservation could duplicate existing machinery or affect other roles. | Upheld. `viewer/app/sessions.js:371–374,2405–2414` provide attempt and unanswered-start handling. | Extend that machinery for planning starts only. |
| Mechanics | minor | A confirmed startup failure can leave the lead unaware after early acknowledgement. | Upheld. `viewer/app/sessions.js:629–640` reports failed synchronous starts to the caller. | Persist a private failure notice for the current lead with the failed attempt. |
| Mechanics | minor | An early settled notification may leave the usable draft pending forever. | Upheld. `viewer/app/lead-input.js:583–590,883–895` settles receipts independently of draft adoption. | Keep pending adoption independent of the notice and re-notify after inherited input settles. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Provision and retire detached planning snapshots | machine/, connectors/ if needed, protocol/app/planning-sub-lead.md | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker | name-guard and planning-sub-lead machine fixtures | done |
| T2 | tricky — Reserve planning starts, return private drafts, recover across restarts | viewer/app/, viewer/AGENTS.md, targeted hub fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-4 | app-hub, restart-routing, follow-through; C1–C3 | done |
| T3 | Update delegated planning and build-transition guidance | protocol/app/ lead, sub-lead, cards, router; docs/guide/; protocol-rules fixture | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-3 | protocol-rules and guide source references | done |
| T4 | Exercise the end-to-end planning conversation | viewer/test/app-planning-experience.test.js and integrated evidence | Sub-lead (GPT-6.2 Sol) | wc-6461754a2edb-sub-lead | S4 and integrated C1–C3 | done |
| T5 | tricky — Enforce approval and the inherited-input boundary | viewer/app planning, sessions, threads and succession; app hub and lead succession fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-5 | Approval and Send/result/Send regressions | done |
| T6 | tricky — Hide private lookup transcript output | connectors/, viewer chat projection and S4/chat fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-6 | C3 with Tool steps Show | done |
| T7 | Use the shared planning-result contract | planning-sub-lead prompt and protocol tests | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-7 | protocol-rules and planning-sub-lead | done |
| T8 | tricky — Check canonical plan status before build admission | viewer planning and session admission; matching hub fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-8 | Earlier correction followed by stale press | done |
| T9 | tricky — Keep extracted report text out of public tool steps | connector or chat projection paths, chat and S4 fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-9 | C3 with extracted report and visible tool steps | done |
| T10 | tricky — Read committed primary plan status on remote multi-repo machines | viewer/app/planning.js, machine service/API as needed, isolated remote multi-repo fixture | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-11 | Real remote multi-repo machine route, S1 | done |
| T11 | tricky — Hide standalone draft lines and excerpts in public tools | follow-through publication, chat and S4 fixtures | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-10 | C3 full and compact tool output after lead replacement | done |
| T12 | tricky — Recheck a waiting builder before first machine launch | viewer planning and session retry paths; hub fixture | Standard (claude, claude-sonnet-5-5) | wc-6461754a2edb-worker-12 | Capacity retry with a corrected plan and fresh approval | done |
| T13 | tricky — Bind the approval to the committed plan and keep temporary reads retryable | viewer planning, card actions, launch paths and hub fixtures; machine plan revision route and contract as needed | Standard (Claude) | wc-6461754a2edb-worker-13 | Approval revision, reopened review, transient remote status, existing replay | done |
| T14 | tricky — Reproduce the corrected approved plan sequence on the isolated real machine | standalone real-machine regression fixture | Standard (Claude) | wc-6461754a2edb-worker-14 | S1 stale press rejected before new card, fresh press launches | done |
| T15 | tricky — Read remote committed plans without a Git origin | viewer planning route and related fixtures, machine status route/API as needed | Standard (Claude) | wc-6461754a2edb-worker-15 | Isolated no-origin remote single-repo assignment and approval | done |

## Log

- Ready check on 2026-12-08. The hub and machine answered the session list. Both services started from the same canonical checkout revision, and the Codex preflight passed. Review and mapping sessions are stopped.
- 2026-12-08 — T3 accepted (band: bigger-scout), revised at `3d12735fc`. Independently reran the protocol fixture, 70 passed. Corrected dead planning-session recovery, stopped-draft usability and the start example before merging.
- 2026-12-08 — Choice: T3, `protocol/app/lead.md`: stated once that "the sub-lead" in build contexts means one started without `--purpose planning`, instead of editing each restart paragraph, to stay clear of the parallel thread's text.
- 2026-12-08 — Choice: T3, `protocol/app/lead.md`: the lead stops a drafter after reading its result.
- 2026-12-08 — Choice: T3, `protocol/app/lead.md`: no planning assignment may start while an approval card is open.
- 2026-12-08 — Choice: T3, `protocol/app/lead.md`: a failed planning sub-lead is replaced by a new assignment only if still needed and no usable result exists.
- 2026-12-08 — Choice: T3, `protocol/app/cards.md`: `report` is optional on a `blocked` planning result, with the reason in `summary`.
- 2026-12-08 — Choice: T3, `docs/guide/threads.md`: the user-facing answer lives on the Threads page.
- 2026-12-08 — T4 is the sub-lead’s integrated check across both services. T2 retains task-owned evidence for C1–C3, which will also be rerun on the integrated build.
- 2026-12-08 — T1 accepted (band: self) at `f1ca9b2f4`. Independently reran the machine name guard (2 passing) and planning snapshot fixture (6 passing). The worker also ran the machine suite (1,429 passed, 2 skipped). T2 must use the attempt-aware DELETE transport to settle recovery.
- 2026-12-08 — Choice: T1, `planning.js`: `input_commit` must be contained in the primary checkout's `HEAD`, not merely exist in the clone.
- 2026-12-08 — Choice: T1, `planning.js`: the thread's checkout is identified by the recorded lead session's worktree or primary worktree.
- 2026-12-08 — Choice: T1, `planning.js`: single-repo `input_members` is `{}`.
- 2026-12-08 — Choice: T1, `service.js` DELETE: cancel identity travels as `thread_id` and `attempt_id` query parameters; a plain DELETE of a drafter also retires its attempt.
- 2026-12-08 — Choice: T1, `service.js`: a failed start is not retired, so the same attempt may be repeated; a replay returns a stopped record as is.
- 2026-12-08 — Choice: T1, `service.js`: planning starts do not fetch from origin, since the pinned commits are local.
- 2026-12-08 — Choice: T1, `service.js`: drafters are also refused the Windows bridge, screens and board/package/assistant relays; project and folder tools stay as for a sub-lead; `session list` stays allowed.
- 2026-12-08 — Choice: T1, `service.js`: a drafter's start ignores `role_prompt` and keeps `role_layers`.
- 2026-12-08 — Choice: T1, `service.js` recovery: a drafting pane with no session record is ended instead of adopted.
- 2026-12-08 — Choice: T1, `service.js` archive: an unsettled planning start makes archive reply `pending`.
- 2026-12-08 — Choice: T1, `service.js` stop: a drafter's pane is killed by exact name (a bare name can match a longer one).
- 2026-12-08 — Choice: T1, `planning-sub-lead.md`: the result's `report` is the draft text itself.
- 2026-12-08 — Choice: T1, `planning-sub-lead.md`: shared `cards.md`, `realism.md` and `repo-law.md` stay in the drafter's prompt; the role file says which rules win.
- 2026-12-08 — T2 candidate `1b28d8ca8` passed its own viewer gate. Acceptance found that cancellation used the older name-only handoff path, so a pending launch could appear settled without T1's exact retirement. Reassigned T2 on the same worker branch with the exact route, C2 restart-plus-retirement scenario, CLI supersession contract, remote discovery, and unlocked slow preparation in its brief.
- 2026-12-08 — T2 accepted (band: self), revised at `b71bde565`. Independently reran the 218 targeted viewer checks. The integrated build passed 288 targeted viewer checks and S4; C2 now waits through explicit pending retirements after restart and admits the replacement only after exact retirement.
- 2026-12-08 — Choice: T2, Result text: `report` is inline text, not a repository path (card contract, T1/T3 told).
- 2026-12-08 — Choice: T2, Storage: a planning result lives on its session record, never in `thread.cards`, so card projections cannot leak it (`planning.js`).
- 2026-12-08 — Choice: T2, Limits: summary is one line of at most 300 characters (`planning-contract.js`).
- 2026-12-08 — Choice: T2, Invalidation: `session stop` keeps a saved result; a separate `planning-close` ends it (`wc.js`, `planning.js`).
- 2026-12-08 — Choice: T2, Invalidation: an approval or done card supersedes every draft; a new planning start does not (`cards.js`).
- 2026-12-08 — Choice: T2, Admission: after Start building, planning is refused until the plan is back in `planning` (`planning.js` `approvalHolds`).
- 2026-12-08 — Choice: T2, Admission: only the current lead may start, read, close or supersede (`planning.js`).
- 2026-12-08 — Choice: T2, Notice: carries the result id and lookup command, no summary (`planning.js`).
- 2026-12-08 — Choice: T2, Adoption: every replacement lead gets one notice for each unclosed draft, even if its predecessor read it (`planning.js` `adopt`).
- 2026-12-08 — Choice: T2, Archive: refused with 409 until every live drafter is retired; the drafter is retired before the machine's own archive checks, so a later refusal leaves it stopped (`planning.js` `retireForArchive`).
- 2026-12-08 — Choice: T2, Launch errors: a placement or preflight error fails the attempt with a notice; only an unanswered machine start is retried (`planning.js` `launch`).
- 2026-12-08 — Choice: T2, Supersede: accepts a session name or result id, and overrides an `adopted` or `set-aside` mark (`planning.js` `supersede`).
- 2026-12-08 — Choice: T2, Retirement: a vanished pane goes through the same exact retirement, and each dead sweep repeats a pending one (`planning.js` `exited`).
- 2026-12-08 — Choice: T2, Cards: "both boundaries" read as the machine's token limit (T1, already done) plus the hub's card admission; `card.js` cannot tell a session's purpose, so it is unchanged (`cards.js`).
- 2026-12-08 — Choice: T2, Discovery: a remote machine that does not answer discovery gives 503, retryable (`planning.js` `discoverRemoteSlug`).
- 2026-12-08 — T4 passed on the integrated build. A scripted provider drove the actual isolated viewer and machine services through held provisioning, a substantive correction, stale result refusal, current adoption, a lead restart, review-ready current input and separately approved build startup. The stock pane shim uses legacy admission; the receipt-ordering fixtures cover enrolled delivery.
- 2026-12-08 — Verification attempt 1 checked `2ff339f23`. Claude passed; GPT found two normal-flow defects, a C3 transcript projection leak, and a duplicated card contract. All four go to remediation. The full run waits for a passing independent attempt.
- 2026-12-08 — T7 accepted (band: scout) at `4492c3982`. The role now points to the canonical card contract. Independently reran 70 protocol checks and six machine planning checks.
- 2026-12-08 — Choice: T7, `protocol/app/planning-sub-lead.md`: kept the advice to cut detail before reasons or open choices, naming "the shared size limit" without the number.
- 2026-12-08 — Choice: T7, `protocol/app/planning-sub-lead.md`: kept "carry the draft in the card itself" with its reason (the checkout is removed), as role guidance.
- 2026-12-08 — Choice: T7, `viewer/test/protocol-rules.test.js`: added the role assertions to the existing contract test instead of a new test.
- 2026-12-08 — T6 accepted (band: self) at `8ae93fce3`. Independently reran 77 chat and S4 checks against identical source bytes. C3 now exercises the actual private tool result with Tool steps Show.
- 2026-12-08 — Choice: T6, `connectors/hub-common.js`: the planning command is matched on call input and step labels only, not on tool output, so reading protocol files that name it stays visible.
- 2026-12-08 — Choice: T6, `connectors/hub-common.js`: the whole tool step is dropped, matching how other private calls are treated, rather than showing it with empty detail.
- 2026-12-08 — Choice: T6, `connectors/codex/hub.js`: polls of any yielded private call are hidden, not only planning lookups.
- 2026-12-08 — Choice: T6, `viewer/test/app-planning-experience.test.js`: the lookup is recorded in the restart turn, where the verifier saw the leak, without adding turn ends.
- 2026-12-08 — T5 accepted (band: self) at `7752a626f`. The independent reruns passed 225 targeted checks and 269 neighbouring checks. A promoted lead must finish inherited user and card inputs before adoption, and a new message after inheritance keeps its ordinary place. Build starts in a delegated thread require an accepted Start building press.
- 2026-12-08 — Choice: T5, `planning.js` `buildAccepted`: a press stops counting once a later planning assignment is reserved; plan status is not read.
- 2026-12-08 — Choice: T5, `planning.js` `buildAccepted`: a press passed on by the assistant or project lead counts, as the user's press.
- 2026-12-08 — Choice: T5, `planning.js` `buildAccepted`: any assignment, including a failed or cancelled one, puts the thread under the press rule.
- 2026-12-08 — Choice: T5, `planning.js` `acceptResult`: the inheritance hold applies to any current lead still inheriting, whoever started the drafter.
- 2026-12-08 — Choice: T5, `planning.js` `inherit`: only entries taken from a predecessor are marked; messages already addressed to the replacement are ordinary.
- 2026-12-08 — Choice: T5, `sessions.js` `migrateSettledEndedLeadQueues`: input released late by a predecessor reopens the inheritance.
- 2026-12-08 — Choice: T6 integration marks planning lookup JSON so a later tool read of the saved lookup stays private as well as direct command output. The S4 regression tests both.
- 2026-12-08 — Integrated remediation reruns passed (295 targeted viewer checks, 77 chat and S4 checks, 135 succession and receipt checks, eight machine checks). Reverification uses `2ff339f23` as picker base.
- 2026-12-08 — Verification attempt 2 checked `e13a1c79b`. Claude passed. GPT confirmed the ordering and prompt fixes and found two remaining cases: a previously accepted press after the current plan returned to review, and an extracted report field in tool output. Both go to remediation before a full run.
- 2026-12-08 — T9 accepted (band: self) at `8f6a1a06e`. The independent 78-test chat and experience gate passed. Full and compact chat both hide the actual extracted report while showing the ordinary comparison tool output.
- 2026-12-08 — Choice: T9, `follow-through-publication.js`: filter at final public assembly rather than in the connectors, so cached parses are checked against current thread state.
- 2026-12-08 — Choice: T9, `follow-through-publication.js`: a report is compared in 200-character blocks, ignoring whitespace, JSON escapes and line numbers; a report under 200 characters must appear whole, and under 24 must be the entire input or result.
- 2026-12-08 — Choice: T9, `follow-through-publication.js`: a step is dropped whole, as the existing lookup filter does.
- 2026-12-08 — Choice: T9, `follow-through-publication.js`: every saved report counts, including adopted and set-aside ones, so a later edit or read that repeats a block of one verbatim is hidden too.
- 2026-12-08 — Choice: T9, `follow-through-publication.js`: only tool steps are filtered; user messages and lead replies are untouched.
- 2026-12-08 — T8 accepted (band: self) at `e668a7657`. Independently reran 229 viewer checks. Fresh build admission checks canonical plan status, including on a remote machine and when a cached status still says approved.
- 2026-12-08 — Choice: T8, `planning.js` `assertBuild`: a replacement builder under the same press may start at `implementing` or `verifying`, because requiring `approved` alone would break dead sub-lead recovery (`protocol/app/sub-lead.md` Resuming).
- 2026-12-08 — Choice: T8, `planning.js` `assertBuild`: `done` is refused, so an old press cannot start another build after the thread finished.
- 2026-12-08 — Choice: T8, `planning.js` `assertBuild`: the 409 for a stale status names the status, or says it could not be read.
- 2026-12-08 — Choice: T8, `sessions.js` admission: no second check when a waiting-for-room build later launches.
- 2026-12-08 — Integrated remediation 2 checks passed (nine focused hub and succession scenarios, 148 chat, experience and protocol checks, 207 adjacent chat and cache checks, eight machine checks). S4 now includes a separate question while the drafter pane is live and the result is held. Reverification uses `e13a1c79b` as picker base.
- 2026-12-08 — Verification attempt 3 checked `1b200fb34`. Both lanes confirmed the remaining C3 line-extraction leak. GPT also reproduced a remote multi-repo status lookup failure. Held for the lead’s decision on the surviving C3 gap after two fix attempts. See REMEDIATION-3.md.

- 2026-12-08 — Collin chose **Fix both** on card `73c220f8-c048-4566-80c5-cd6c645410bb`. Correct remote multi-repo status against the committed primary plan and hide recognizable saved draft lines and excerpts from public tool steps, including after lead replacement. Collin accepted suppression of unrelated tool output that repeats the same draft text. Different comparison output must remain visible.
- 2026-12-08 — T11 accepted (band: self) at `d072a3364`. The targeted chat, S4 and follow-through gate passed 97/97 on the worker branch and after the integration refinement.
- 2026-12-08 — Choice: T11, public tool steps: use exact 24-character windows after normalizing spaces, escapes and tool line prefixes. Keep a 16-report cache. Supersede the worker's separate window cap with the existing 24 KiB admission limit and include any exact 12–23-character standalone line, including multiword lines. Tiny whole reports are matched by exact section text. A different comparison and ordinary short output remain visible.
- 2026-12-08 — Choice: T11, fixture: the unrelated tool comparison uses different source text, because Collin approved hiding distinctive reproduction from any tool.
- 2026-12-08 — T10 accepted (band: self) at `3a96b1ef0`. Independently reran the remote multi-repo and hub tests (195 passed), the name guard and machine planning tests (8 passed), and the integrated remote fixture (2 passed).
- 2026-12-08 — Choice: T10, `planning.js`: use the existing machine plan-files list route with the primary repo. Keep the single-repo status path. Discover the slug through the real machine route in the new fixture.
- 2026-12-08 — Choice: T10, remote multi-repo fixture: make the hub reserve a snapshot without provider accounts, then provision it through the real machine route using its admitted revisions. The integrated assertion reads the plan in the resulting checkout. Provider placement is covered by the separate S4 fixture.
- 2026-12-08 — Verification 4 independently confirmed both REMEDIATION-3 fixes at `e86bdb4f1`. A builder that has not reached the machine can still be waiting for capacity when a correction invalidates approval. T12 covers that first launch path. The Claude start fell back to GPT, so the run used that verifier alone.
- 2026-12-08 — T12 accepted (band: self) at `54765d11b` with the integrated capacity-gate refinements. Three focused cases passed on the worker branch. The independent verifier probe changed from a first machine launch to a stopped reservation with no machine session. The integrated S4/chat/remote/succession gate passed 138/138 and machine tests passed 8/8.
- 2026-12-08 — Choice: T12, waiting build: bind the private pending start to the approval card and press time. Revalidate once placement can launch, stop obsolete or unbound reservations with the refusal reason, and keep unclassified failures retryable. Require recorded machine launch evidence for recovery under an implementing or verifying plan. A prior machine attempt already sent keeps its existing replay path.
- 2026-12-08 — The combined viewer rerun passed 300 of 301. The unrelated fresh Done rows fixture failed at thread setup and passed on immediate isolated retry (1/1) and in the complete follow-through R18 file (19/19). Re-run the combined gate in independent verification.
- 2026-12-08 — Verification 5 failed at `8ea890f8993dce5a085b6c365f077db8aa5460f7`. Both approved REMEDIATION-3 fixes and all required commands passed. The stale approval survived T8 and T12 when a corrected plan was saved as approved before its next card. Two new findings cover review delegation and temporary remote status failures. See REMEDIATION-5.md. Paused for the lead's decision under the two-attempt rule.
- 2026-12-08 — Collin chose **Fix the approval checks** on card `4a311243-3b20-4e9d-a5c1-3d4e2135ea58`. Unsent first build launches must match the exact committed plan revision bound to the accepted Start building press. Preserve replay after a machine start was sent. Release delegation when a superseded approval is followed by reopened review. Keep a valid reservation waiting and retry while remote plan status is temporarily unreadable. Reproduce the stale sequence and fresh approval on an isolated real machine before independent verification and the full run.
- 2026-12-08 — T14 accepted (band: self) at `dde301e1d`. The isolated real-machine test failed on the old code and passed after integration, with no stale start body reaching the service. The fresh press reached a ready builder pane. The capacity fixture uses real hub usage events and the real start observer with scripted provider panes. The combined real-machine approval, remote multi-repo and S4 command passed 4/4.
- 2026-12-08 — T13 accepted (band: self) through `c6e70390b`. The worker's final viewer gate passed 316/316 and its machine gate 12/12. Integrated machine plan-files, planning and name guard checks passed 12/12, and the handoff status revision case passed. The integrated viewer rerun and independent verification retain the isolated approval regression.
- 2026-12-08 — Choice: T13, approval binding: the approved revision is the last PLAN.md-changing commit at the committed primary HEAD. Approval post and press require approved status. A later change or restore needs a new card and press. Unbound legacy approvals in delegated threads also need a new card. Older remote machines without the revision fields remain blocked from starting and report that an update is needed.
- 2026-12-08 — Choice: delegated build transition: record capped approval receipts and required Build accepted entries in IDEA.md, so the exact PLAN.md revision survives the approval audit. Legacy lead instructions keep their existing PLAN.md record. The ordinary Send path was outside these changes.
- 2026-12-08 — Verification 6 passed all three approval mechanics fixes but found that a remote single repo without origin cannot use the current status check, plus inconsistent lead receipt/restart wording. The receipt guidance now consistently uses IDEA.md for delegated approvals. T15 removes the unnecessary dependency on handoff origin discovery. See REMEDIATION-6.md.
- 2026-12-08 — T15 accepted (band: self) at `4bdb4cc78`. The real no-origin probe failed on the prior tree and independently passed alongside the other real approval and remote fixtures (5/5). Committed plan-files reads are shared across remote single and multi repo; the temporary handoff status extension was removed. The integrated real-service and protocol gate passed 76/76, and the machine planning and plan-files checks passed 12/12.
- 2026-12-08 — Choice: the no-origin regression removes origin after creating the lead checkout and checks the actual planning launch and approval press. It does not launch a builder in that repository because the existing build checkout path fetches from origin.
- 2026-12-08 — Independent verification 7 passed on `9e4c64848c3f372110ab8db3250de32c3e09504e`. The same commit completed the full run. Eight waiting-label browser failures reproduced with the same assertions on comparison commit `5740e2dca56dfffe03eefc73489458154fe2e993`; every other suite exited zero. COMPLETION.md records the exact suite summary and fixture limitations.
