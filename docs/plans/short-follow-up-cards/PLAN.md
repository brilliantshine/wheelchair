---
slug: short-follow-up-cards
status: done
created: 2026-12-09
---

# Shorter follow-up cards

**Idea:** `IDEA.md`

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode | Plan for both displays, existing cards and exact approval. | user |
| 2 | Cover split offers and follow-up confirmations, including older cards with a saved brief | The phone and desktop screenshots show the same long brief across two different question paths. | user |
| 3 | A confirmation of the same proposal references the saved scope on the original question and keeps its own consent receipt | The same brief stays readable on both cards, and each approval can be checked against what that card displayed. | defaulted |
| 4 | Keep the change limited to follow-up questions and explicitly check the neighboring question workflows | Question cards carry decisions throughout wheelchair. A presentation change must preserve how answers and approvals advance those workflows. | user |
| 5 | Approved the three previews in question 157061cf-008e-46db-bb4d-40eae15e4ead, group ga-001c489b-e44e-45cb-827b-62919be2c2c5, version gv-e9be0842-925e-4fb0-8cf1-004e5053f640. | Put the short choice up front and make the full scope available through its own control. The ordered files and sizes are recorded below. | user |
| 6 | Save fresh scope on a new consent question and share a single child for all confirmations of the same proposal. | A change to scope needs fresh approval. Repeating the same proposal must never open a second child or change another thread. | review-round-1 |
| 7 | Freeze the board destination by ID and treat older prose disclosures as reading aids. | Group names can change, and old text cannot establish new authority. | review-round-1 |
| 8 | Give opening a child and adding to an unopened thread distinct consent records. Reuse an existing child only with evidence from the proposal the user approved. | Both operations need a clear choice, and a repeat confirmation must finish without creating another child. | review-round-2 |
| 9 | Freeze the exact addition text and publish a grouped child only once its approved placement is saved. | Approving a destination does not approve different work. An interrupted placement must not expose a follow-up outside the group chosen. | review-round-3 |
| 10 | Proceed to build approval at the review limit for Spec `9ca89905ab0734ef27e9fc5c9bf49b36f7aa6bad`, carrying checks 1–9 under Check Once Built. | The remaining checks need the running app, and the user chose Move to build. | user |

## Spec

### Mockups

| File | Screen and state | Viewport |
|------|------------------|----------|
| `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-closed.html` | Phone split offer — scope closed | 390 × 844 |
| `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-open.html` | Phone split offer — scope open | 390 × 844 |
| `docs/plans/short-follow-up-cards/artifacts/mockup-desktop-confirmation.html` | Desktop follow-up confirmation | 1024 × 768 |

### Decision copy and full scope

- Keep the visible explanation to one or two short sentences per choice. Provide the exact scope before choosing, including the follow-up title, full summary, dependency, commits and group when applicable. Toggling the scope never submits an answer. Read-only cards with that scope keep it accessible. Render the brief as text with readable breaks and wrapping.
- Apply the same behavior on the thread page and in its assistant popup. Preserve other question behavior, including mockup approvals, picked state and the option to answer in your own words. Keep the details control keyboard-operable and preserve its open state across refreshes of the same card.
- Update the agent rules in `protocol/app/lead.md` and `protocol/app/cards-lead.md`, the relevant user guide entry and index, and the page-facing API description as needed. The short copy explains what choosing means. The full brief comes from the saved proposal.
- Browser checks: `npm --prefix viewer run test:browser -- app-threads.spec.js app-assistant-popup.spec.js`. Cover phone and desktop, both card types, an already answered card, keyboard open/close, a refresh while open, accessible full text, and the separate choice and answer controls.

### Exact scope and saved cards

- For structured review offers, keep the validated child fields as the record of scope. Accept short option copy for the new format, while keeping the existing inline exact-field submission format valid for older agents and stored cards. Separate the validation of a valid saved proposal and option from parsing exact fields in old visible text. Missing evidence on a legacy record cannot qualify as a new-format offer.
- A new ordinary consent question for opening a follow-up supplies either fresh child fields or an explicit reference to an earlier question with a verifiable proposal in the same thread. Use fresh fields for first offers and changed scope. Resolve and validate the chosen input server-side before storing the question, then bind its frozen fields to its one affirmative follow-up choice. Reject conflicting inputs, invalid choice bindings and missing, cross-thread or ambiguous references. Copy scope and proposal identity for a repeat. A fresh or revised proposal gets its own identity and approval. Both paths must show the frozen fields after reload, lead replacement or restart.
- Stamp every newly accepted ordinary follow-up consent offer server-side, as either opening a child with saved scope or adding to an identified existing stub. Require exactly one such operation and exactly one affirmative `follow-up` option with its frozen payload, with distinct option IDs and labels. Keep normal rules for other options, including plan or fix consent and a decline. A button press on the scoped follow-up must match that exact option. Classify an own-words answer as `follow-up` only when it clearly and unconditionally accepts that option's payload. Classify plan, fix and decline answers using their existing rules. Store the offer and option binding with the accepted decision and check both before applying it. A stored pre-upgrade ordinary consent offer without the stamp continues through its former authorization rules. This compatibility applies only to offers previously stored by the hub. Older agents can still submit structured review offers with existing inline scope, while a new ordinary follow-up card needs the operation even if its author is still running old instructions. Give that author a refusal explaining how to repost. Other consent actions keep their existing admission and completion rules.
- When delivering a typed answer to an ordinary scoped card, give the lead a trusted, private record of the exact operation, affirmative option and approved-fields candidate from the saved offer, including the full child brief or the destination and exact addition text. Deliver it with the exact answer notification and the instruction to classify as `follow-up` only for unconditional acceptance of that payload. A condition, different scope or target, question or decline does not authorize the follow-up. Keep the same context available on queued delivery, continuation and lead replacement from saved state, without exposing the trusted envelope or receipt in public chat. The hub derives the option and payload binding from that saved offer and exact delivered answer. It refuses a scoped `follow-up` classification with missing or mismatched context or receipt. Do not require a new context to classify a separate plan or fix option on the same card. Specify this delivery and classification in `protocol/app/lead.md` and in the trusted follow-through instructions that reach already-running leads.
- If a lead is confirmed to have received an ordinary scoped typed answer but a usage limit interrupts it before classification, transfer that unfinished answer when a replacement takes over. Once the old input's delivery status is resolved and the replacement can receive input, redeliver the saved answer and its exact context in a private recovery entry with a newly issued receipt bound to the same decision and the replacement's delivery. This receipt handoff is separate from the exhausted general continuation budget. Record it durably so replay uses the same pending delivery and does not create a second user answer or repeat an effect. Invalidate the old lead's receipt, honor queued stops and corrections before acting, and skip redelivery for settled or canceled decisions. Use existing recovery for already classified or partly applied work. If prior delivery cannot be verified, require a new user decision. Leave general follow-through limits unchanged. Encode saved text as data inside the private envelope so text quoting a reserved marker cannot change the delivery or its public projection.
- For an addition, name the existing unopened thread in the choice and make the exact text to add available before the user chooses. Keep the option copy short and use the same separate disclosure if needed for longer text. Freeze the validated same-project target ID and exact addition text with the offer. At application, require a matching `adds_to` and `summary` on the accepted decision before saving the target. Keep existing target eligibility, dependency restrictions and replay rules. Changed text or an ineligible target needs a fresh offer. Do not substitute another target or open a child on an addition approval. An addition has no child proposal identity.
- If scope specifies a board group, resolve it to the current project's stable group ID when freezing a fresh proposal. Show its readable name and bind placement to that ID alone. A rename keeps the same destination. An old saved name alone never proves historical group identity, even if only one group now matches. Accept documented saved ID evidence from the original offer or require fresh scope and approval before placing a new scoped or legacy exact-review child. Check the ID when placing an unpublished child. Refuse a deleted group without silently falling back to another group or no group. Keep absent group as a distinct choice. A verified existing published child is reuse of the earlier result and carries no new placement check or effect, even if its group was later deleted.
- At stub creation, check the accepted decision and exact match of all five fields before side effects. A scoped offer to open a follow-up allows only creation of its own child. Reject `adds_to` and flags for other child-creation workflows for that decision before mutating a destination. Keep current review and ordinary consent checks distinct, including typed answers, current authority checks and exact receipt. A question, condition, change to scope or decline does not approve the saved child. Opening details or answering a different card grants no approval. Preserve unscoped consent and independent workflow authority.
- Correlate repeat confirmations and their source through a durable proposal identity. Serialize all new scoped child creation for that identity under the parent. Save a durable reservation with a stable child ID before creating the child. On retry, recover the already-created child or continue the same reservation instead of allocating another ID. Finish any pending approved board placement on that child before reporting success. If an older source already established one matching child, report the existing child. Ambiguous prior effects block creation until resolved. Match by the proposal or provable historical approval, not by title resemblance.
- Until the publication record is durable, keep the reserved child out of the board, thread lists and peer discovery. Refuse opening it or offering or applying an addition to it, including direct requests by ID. Durable approved placement is required before saving the publication record and does not unlock any path on its own. A board read overlapping publication must omit the child or show it with its approved placement. If the frozen group is deleted before publication, retire the unpublished reservation and its incomplete placement, refuse that approval and ask for a new offer. A fresh approval for a different destination starts only after the abandoned reservation can no longer publish. Deleting a group after a child is published keeps the normal board behavior and leaves that child available to complete a repeat.
- On a repeat card, if a matching published child is verified, tell the user up front that the app will reuse that child in its current location. Otherwise explain that approving opens the follow-up if it does not exist and reuses it if another approval opens it first. Show the original board group as part of the original approved scope, without promising new placement. For a separately accepted repeat, require its own valid receipt and working decision. When that decision attempts to open its exact already-completed proposal, record a new private completion link from that working decision to the verified existing stub card and child. Return the existing stub card ID. Permit `done` with that ID for this decision only after the hub saved the link under the current receipt. Keep evidence rules for unrelated decisions and calls without a verified link. Do not post another stub card or mutate the completed child. Replaying completion is safe after a restart.
- Admit a repeat only when a verified existing child can be reused or the saved proposal can still create its first child. If durable evidence makes prior creation ambiguous or a required destination is already unavailable, refuse the actionable offer with the specific reason. The lead clarifies what happened or seeks fresh scope before offering a new decision. If that state changes after admission, recheck it before applying the approval. Reuse of a verified published child never depends on the original board group still existing.
- Project only the data the user needs to read the brief. Keep approval receipts, tokens, ledgers, and source bookkeeping private. A legacy structured offer or confirmation with a complete, verifiable five-field block can display those fields separately and preserve its short option prose. For older saved ordinary consent questions, identify the affirmative option from the saved follow-up action or an unambiguous stored follow-up choice. Collapse only structurally separated exact fields and new structured scope. Keep the original option visible on pending and answered cards when prose has no trustworthy structural boundary, including prose separated by an ordinary paragraph break. Displaying old text changes no stored approvals and never supplies a missing scope snapshot.
- Targeted Node checks: `npm --prefix viewer test -- test/app-follow-through-r21.test.js test/app-follow-through-r25.test.js test/app-follow-through-r19-check.test.js test/protocol-rules.test.js`. Cover acceptance and rejection at the normal card and stub entry points, exact-field changes, restart and retry, no public internal fields, authorization boundaries for legacy questions and compatibility with ordinary cards. Include a replacement lead receiving the scoped typed-answer context, a condition such as “Yes, but skip migration” that does not approve the original brief, and a blocked repeat rejected before a choice is displayed.

### Compatibility checks for other question cards

- Only opt into the new rendering and exact-scope consent checks when the card has valid follow-up scope data. Keep the existing button, typed answer, dismissal and withdrawal paths for other cards. Use the existing routing for plan and fix consent, mockup approval, package roadmap confirmation and overlap questions. Review the unchanged callers of any shared helper touched by the implementation.
- Run `npm --prefix viewer test -- test/app-questions.test.js test/app-follow-through-consent.test.js test/app-gallery.test.js test/app-packages.test.js`. In review and verification, explicitly check plain questions, plan and fix consent, mockup approval, and package roadmap confirmation. In the browser checks above, verify a plain question still submits its option and its own-words answer through the current controls without a scope disclosure.
- Run `bash machine/test/run.sh machine/test/service.test.js machine/test/package.test.js machine/test/assistant.test.js machine/test/name-guard.test.js` for the changed role prompts and viewer entry points.

```mermaid
flowchart TD
  A[Show the short choice and save the exact scope] --> B[Let the user open the full scope]
  A --> C[Receive a choice or a typed answer]
  B --> C
  C --> D[Check the approval against the saved scope]
  D --> E{What did the user approve?}
  E -->|Add to a thread| F[Apply the exact text to the approved destination]
  E -->|Open a follow-up| G{Is the matching follow-up published?}
  G -->|Yes| H[Return the existing thread]
  G -->|No| I[Save approved placement before publishing the child]
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Interrupt the hub after saving the child but before recording the parent result. Restart and retry the same approved confirmation, then try a separately approved repeat of the same proposal. The original child is recovered, and the proposal still has exactly one child. | review-round-1 |
| 2 | Interrupt the hub after saving a grouped child but before placing it. With the destination still present, restart and retry. The original child is placed in the approved group and no second child appears. | review-round-2 |
| 3 | Lose the response after saving the repeat decision's completion link. Restart and replay the delivery. The same original stub card ID is returned, and `done` settles that repeat without posting a second stub card. | review-round-3 |
| 4 | Interrupt placement, delete the approved group before recovery, and retry. The unfinished child is never openable or listed. Fresh approval for another destination produces only one visible child. | review-round-3 |
| 5 | Pause a board read after loading placement, publish the child, then resume the read. The response either omits the child or shows it in the approved group. Also pause between durable placement and durable publication. Discovery, opening and direct addition by ID all refuse the unfinished child. A later read shows the published child normally. | review-round-4 |
| 6 | Race group deletion against publication after placement is durable. If deletion commits first, the reservation stays hidden and is retired. If publication commits first, normal group deletion leaves the published child available for reuse. | review-round-6 |
| 7 | Replace the lead after it receives an unconditional typed approval for an ordinary scoped follow-up but before classification. The replacement receives the original answer and frozen brief, can apply the exact approval with its new receipt, and cannot use the superseded receipt. | review-round-8 |
| 8 | Repeat the pre-classification replacement with an exhausted usage-limit continuation budget. The successor receives a fresh accepted receipt for the same decision. Replaying the transfer creates no additional answer or child, and a later queued stop or correction prevents the successor from applying the earlier answer. | review-round-8 |
| 9 | Deliver a scoped typed answer whose saved brief quotes a reserved trailer marker. The lead sees the exact text and can use its receipt. Public chat shows only the ordinary answer notification. | review-round-8 |

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `b160ac78752c056c620f53b23c90f88cf57ecabc`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | A new or revised follow-up can lack a prior question with the same exact scope. | upheld | Allow its own consent question to freeze a fresh brief. Use a prior-question reference for a repeat of an existing proposal. |
| Intent | blocking | An older ordinary consent confirmation can contain a full prose brief without the five labeled fields. | upheld | Specify a display-only path for reliably identified prose briefs, without treating one as exact-scope approval evidence. |
| Intent | major | A scoped open-follow-up decision could post `adds_to` and change an existing stub. | upheld | Require a new child and reject redirecting that decision to another stub before any mutation. |
| Mechanics | blocking | The same `adds_to` redirect can bypass the displayed choice. | declined | Duplicate of the intent finding. One fix covers both. |
| Mechanics | blocking | The original offer and its confirmation can independently create two children for the same proposal. | upheld | Share a stable proposal identity and its single child across both approval paths. |
| Mechanics | blocking | A revised brief has no way to obtain its own scoped ordinary consent. | declined | Duplicate of the intent finding about fresh scope. |
| Mechanics | blocking | A saved group name can resolve to another board group by the time the child is created. | upheld | Freeze a stable group ID and handle an unavailable group before placement. |
| Mechanics | minor | A restart between saving the child and recording the parent result can create a duplicate. | check-once-built | Verify recovery at the partial-save boundary using the durable proposal identity. |
| Mechanics | minor | The Spec omits machine checks selected for prompt and viewer changes. | upheld | Add the four targeted machine test files. |

### Round 2 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `36a6061690497aa096dad27b24a61a26d43c74b0`. **Outcome:** unclean.

**Changed since Round 1:** Fresh and referenced consent scope, verified board destination, single-child creation and restart, older prose display, and targeted machine checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | The same ordinary `follow-up` action can create a child through a new unscoped card. | upheld | Distinguish newly posted offers in server-owned state and require saved scope for new child creation. Give existing offers a compatibility path and keep additions distinct. |
| Mechanics | blocking | A legacy group name can resolve uniquely today to a different group than the user approved. | upheld | Require stable historical group ID evidence or fresh approval. A current name match is insufficient. |
| Mechanics | major | A separately approved repeat needs its own completion evidence even when the child already exists. | upheld | Record the existing child against the repeat's accepted receipt and validate it as specific evidence on completion. |
| Intent | major | A user can authorize adding work to an existing stub. New child-scope requirements must preserve that path. | upheld | Give new additions their own operation and destination in ordinary consent. Preserve existing eligibility, choice and delivery. |
| Intent | minor | A restart after saving a grouped child can leave its placement unfinished. | check-once-built | Verify recovery completes the approved group placement on the already saved child. |

### Round 3 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `2fbd0ec3e074806426b741e3b21bf8b905e42f4b`. **Outcome:** unclean.

**Changed since Round 2:** Explicit open versus add operations, prior offer compatibility, historical group ID evidence, repeat completion receipt, and restart during board placement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | The add-to offer records the destination but permits a different addition to that same thread. | upheld | Freeze the proposed addition text and verify it with the target before applying any change. |
| Intent | major | An interrupted group placement can leave a child visible if the approved group is deleted before recovery. | upheld | Keep unfinished children out of the lists and unavailable to open until approved placement is complete. Cancel the unpublished reservation if the destination is lost. This protects the exact approval boundary even during the rare combined failure. |
| Mechanics | blocking | A matching addition destination can still receive a different summary. | declined | Duplicate of the intent finding about binding the addition text. |
| Mechanics | major | A new approval after destination deletion can create another child while its unfinished predecessor remains visible. | declined | Duplicate of the intent finding about retiring a child whose placement cannot finish. |
| Mechanics | minor | A lost reply can cause generic delivery replay to return a different ID for a completed repeat. | check-once-built | Verify replay returns the original stub card ID and that `done` accepts it for the repeat. |

### Round 4 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `95f14385cb49ee37081c8500bb2bfa51d04def5a`. **Outcome:** unclean.

**Changed since Round 3:** Exact addition text, publication after placement, retirement of an unpublished reservation, and delivery replay checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major (rare path) | An unfinished reservation could appear in peer discovery or accept an addition by ID even while ordinary opening is blocked. | downgraded to minor | The publication rule already makes the reservation unavailable. Clarify that peer discovery and direct addition eligibility enforce the same gate at offer and application. Do not rely on the combined placement failure and later group deletion to surface the issue. |
| Mechanics | blocking | One saved addition could be applied under either of multiple affirmative options. | upheld | Bind one exact offer payload to one affirmative option and check that binding at admission and application. |
| Mechanics | major | The deleted-group refusal contradicts reuse of a child published before that deletion. | upheld | Limit refusal and retirement to unpublished children. Reuse the published child before checking placement for new work. |
| Mechanics | minor | A board read can straddle publication and splice old placement into a new visible thread. | check-once-built | Verify a read either omits the child or shows its durable approved placement. |

### Round 5 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `1b15c92c71da774154fdf34d9f1ff758c143459c`. **Outcome:** unclean.

**Changed since Round 4:** One exact affirmative option, unpublished destinations are ineligible for additions, reuse of already-published children after group deletion, and board read visibility during publication.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Requiring all other options to be `none` would reject a valid plan or fix choice beside a follow-up. | upheld | Scope only the designated follow-up option. Keep the usual rules for other actions on the same card. |
| Intent | minor | A repeat can show the original group after the existing child has moved or its group was deleted. | upheld | Label the reused result up front and preserve the original approved scope in the disclosure. |
| Mechanics | major | Placement can be durable before publication, while retirement is still possible. | upheld | Gate all eligibility on durable publication, with placement as a prerequisite. |

### Round 6 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `bf55cc4b66c8e96964a617eb491b327dec7c7d76`. **Outcome:** unclean.

**Changed since Round 5:** Durable publication gate, preserving mixed choices, and wording about an existing follow-up's location.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | A repeat can be offered before there is a published child to reuse. | upheld | Use conditional copy until a matching published child is verified. Then describe reuse without promising another placement. |
| Mechanics | major | Repeat copy can promise an existing child when it might create the first one. | declined | Duplicate of the intent finding. The same conditional wording covers both. |
| Mechanics | minor | The scope-specific own-words rule could be read as applying to a fix or plan choice on the same card. | upheld | Clarify that only classification as `follow-up` checks acceptance of the exact follow-up payload. |
| Mechanics | minor | Group deletion can overlap the last publication write. | check-once-built | Verify both durable orderings of deletion and publication. |

### Round 7 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `8cd4750dc6558be6b25742f41f9e4223e999f6ca`. **Outcome:** unclean.

**Changed since Round 6:** Repeat cards distinguish the first-ever creation from reuse of a verified existing child. Scoped own-words classification applies only to the follow-up option. Record the group deletion and publication check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | A lead handling a typed answer, including after replacement, may receive no exact brief or scoped classification rule. | upheld | Supply the frozen approval context with the trusted typed-answer delivery and verify the receipt binding before classifying it. |
| Mechanics | minor | A known blocked repeat could promise creation or reuse when neither is currently possible. | upheld | Refuse to post an actionable repeat when known evidence blocks both outcomes. Clarify what is missing before offering a new choice. |

### Round 8 — 2026-12-09

**Lanes:** Intent (GPT / gpt-6.2-sol); mechanics (GPT / gpt-6.2-sol); cross-family: no.

**Input:** `b37aa2240cb0e84e6b1d6cd538ffa2e93b15c1dd`. **Outcome:** unclean.

**Changed since Round 7:** Exact saved context for typed answers across lead replacement, and refusal of repeats blocked before posting.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Replace a lead between receiving and classifying a typed approval for an ordinary scoped offer. | check-once-built | Check Once Built 7 covers redelivery of the scope and rejection of the superseded receipt. |
| Mechanics | major | A usage limit can exhaust the continuation budget before the old lead classifies, while transfer invalidates its receipt. | upheld | Give the same unfinished scoped answer a narrowly scoped receipt redelivery after confirmed transfer. Preserve stop and correction ordering. |
| Mechanics | minor | Saved brief content can itself contain a reserved trailer marker. | check-once-built | Verify exact private data delivery and the ordinary public answer projection with that content. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Saved T1 admission and private receipt work at the pause | partial | Original branch `wc-b70fd500c6ff-w1` at `e50d57ed6` with its T1 report. The resumed T1 task reused the scoped input, board ID and encoded context ideas. | The earlier report recorded gaps. The accepted replacement and rerun are in reports/T1.md and the Log. |
| Saved T4 rendering and browser fixtures at the pause | partial | Original branch `wc-b70fd500c6ff-w2` at `075471b1c` with its T4 report. The resumed tasks reused the disclosure, wrapping and fixture work. | The old-base tests passed. The accepted replacement, current-base tests and preview evidence are in reports/T4.md and the Log. |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Scoped follow-up offers in the hub: `follow_up` question field, server stamp and option binding, repeat references, short `review_stub` copy, public `follow_up_scope` and legacy display projection, private typed-answer context and classification check (CoB 9) | `viewer/app/card.js`, `cards.js` (question admission), `follow-through-consent.js`, `follow-through-publication.js`, `follow-through.js`, `threads.js` (`press`), `chat.js` (scope projection), `connectors/hub-common.js` (prompt/trailer), `viewer/app/API.md`, `viewer/test/*.test.js` | Standard (Gemini / claude-sonnet-5-5) | wc-b70fd500c6ff-worker-3 | Spec targeted and compatibility Node checks + new `app-follow-up-scope.test.js` | done |
| T2 | tricky: Reserve one stable child and publish only after durable placement, retire unavailable destinations, and gate discovery, opening and adding (CoB 2, 4–6, first effect of 1) | `viewer/app/follow-up-children.js`, `cards.js` (first stub effect), `threads.js`, `boards.js`, `peers.js`, `views.js`, `routes.js`, polling projection, `follow-through-consent.js` (unpublished offer gate), reservation and existing stub/board tests | Standard (GPT / gpt-6.1-terra, xhigh) | wc-b70fd500c6ff-worker-10 | Spec targeted Node checks + reservation and board tests | done |
| T3 | tricky: Scoped typed answer across lead replacement and usage-limit interruption: transfer, fresh receipt, invalidate old receipt, stop and correction ordering (CoB 7–8) | `viewer/app/follow-through.js`, `succession.js`, `lead-input.js`, `lead-recovery.js`, `live-restart.js`, `follow-through-publication.js` (recovery privacy), `viewer/test/*.test.js` | Heavy (GPT / gpt-6.2-sol, xhigh) | wc-b70fd500c6ff-worker-17 | follow-through and succession Node tests | done |
| T4 | Short choice and separate full-scope disclosure on question cards, thread page and assistant popup | `viewer/pages/thread.js`, `assistant-popup.js`, `thread.css`, `assistant-popup.css`, the two browser specs | Standard (GPT / gpt-6.1-terra) | wc-b70fd500c6ff-worker-6 | `npm --prefix viewer run test:browser -- app-threads.spec.js app-assistant-popup.spec.js` | done |
| T5 | Agent rules and user guide for scoped follow-up offers | `protocol/app/lead.md`, `protocol/app/cards-lead.md`, `docs/guide/`, `viewer/test/protocol-rules.test.js` | Standard (GPT / gpt-6.1-terra) | wc-b70fd500c6ff-worker-7 | `protocol-rules.test.js` + Spec machine tests | done |
| T6 | tricky: Bind repeat approval to the verified original result and durable completion link, finish scoped addition and legacy display compatibility (CoB 1 and 3) | `viewer/app/follow-through-consent.js`, `cards.js` (repeat and addition), T2 helper as needed, repeat and scoped-offer tests, `viewer/test/app-follow-through-r21.test.js` (historical group identity and legacy recovery) | Standard (GPT / gpt-6.1-terra, xhigh) | wc-b70fd500c6ff-worker-18 | Spec targeted Node checks, including the full r21 file, plus reservation and repeat tests | done |
| R1-1 | Preserve conditional text when projecting older follow-up choices | `viewer/app/follow-through-consent.js`, `viewer/test/app-follow-up-scope.test.js` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Scoped-offer Node test including the reproduced condition | done |
| R1-2 | Match the approved open scope padding | `viewer/pages/thread.css`, `viewer/pages/assistant-popup.css` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Scoped disclosure browser checks in Chromium and Firefox | done |
| R2-1 | Keep timing and approval gates visible anywhere in older option text | `viewer/app/follow-through-consent.js`, `viewer/test/app-follow-up-scope.test.js` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Scoped-offer Node test with both verifier phrasings | done |
| R2-2 | Recover structured review approvals using verifiable original evidence | `viewer/app/follow-through-consent.js`, `viewer/app/cards.js`, `viewer/test/app-follow-up-repeat.test.js` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Scoped repeat and reservation Node tests | done |
| R3-1 | Preserve original legacy option wording where no saved scope boundary is verifiable | `viewer/app/follow-through-consent.js`, `viewer/app/API.md`, `viewer/test/app-follow-up-scope.test.js` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Isolated main and candidate probe, Spec viewer and scenario checks | done |
| R4-1 | Refresh source citations shifted by the legacy projection change | `docs/guide/stubs.md` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Verify cited functions and protocol rules | done |
| R5-1 | Restore the Agents API source location shifted by the updated projection contract | `viewer/app/API.md` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Compare the cited API entry with the previously verified location | done |
| R7-1 | Read publication state only for feature lists with a witnessed child | `viewer/app/views.js`, `docs/guide/threads.md` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Feature list, slug and reservation tests, then full retry | done |
| R8-1 | Cite the archived-thread filter in the threads guide | `docs/guide/threads.md` | Sub-lead (GPT) | wc-b70fd500c6ff-sub-lead-2 | Independent source verification | done |

## Log

### Build paused at the user's request — 2026-12-10

The user paused the build before restarting the app. Wait for an explicit request from the user to resume. The build session and both active work sessions were stopped. The main worktree was clean at `ae11d72d2` with task assignments saved. The two worktrees were clean, with partial work saved at `e50d57ed6` on `wc-b70fd500c6ff-w1` and `075471b1c` on `wc-b70fd500c6ff-w2`. Leave both worktrees in place. Reconcile their commits and reports before dispatching tasks if the user later resumes. No work was integrated, verified as a build, or pushed before the pause.

### Build resumed after the viewer update — 2026-12-10

The user asked to assess the machine before restarting the build. Viewer fix PR #363 is merged, and the machine service reports the deployed revision `7875a831261fefd03280ca3910ee531ab16d00a8`. Both services were running without restarts. The Ready check and Codex preflight passed. The host had 24 GiB of available memory and 302 GiB of available disk. A five-second sample showed the viewer at 1.3% of one CPU. The build resumes under the existing approval. Reconcile saved worker commits with current main before depending on them.

- 2026-12-10 — Restart reconciliation: session list confirms both original workers are stopped and no implementation task landed. T1’s saved report marks the patch incomplete, reports failing validation and has no evidence for check 9. T4’s saved report includes browser passes and all three captures on the old base, with final fixture edits checked in Chromium. Both task IDs return to pending. T2, T3 and T5 remain pending.
- 2026-12-10 — A three-way preview against main `7875a8312` found conflicts for T1 in `viewer/app/API.md` and `viewer/app/follow-through-publication.js`, and for T4 in `viewer/pages/thread.css`. Other shared code changed in the same update. Integrate main on the feature branch, then adapt and verify saved work on new worker branches, preserving the original branches and worktrees at their recorded tips.

- 2026-12-10 — Integrated main `7875a8312` in `8e1fac68a`. Dispatched T1 on a new branch to adapt and finish the saved WIP against that base.

- 2026-12-10 — Dispatched T4 on a new branch to carry forward its saved rendering and browser tests, reconcile the updated UI, and capture the three approved preview states again.

- 2026-12-10 — Baseline on the integrated main commit, before applying any task diff: the named question, consent, gallery and package suites passed 157 tests. T1 also owns the page-facing scope projection in `chat.js`. T4 comparison uses the answered desktop state shown in the approved file, with the picked label and scope closed.

- 2026-12-10 — T1 accepted (band: self): read the new diff and committed report, adapted the saved admission and receipt ideas, and reproduced all targeted gates plus the affected compatibility suites (409 tests, zero failures). Check Once Built 9 passes. The machine accepted the corrected full revision for the comparison result and recorded its no-capture checkpoint. T2 owns the interim review-stub check and the remaining reuse/publication and legacy display edge cases. T4 must use T1's committed browser contract.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: proposal identities are UUIDs for fresh scope, `legacy-review:<card id>` for a legacy exact review card, and the stamp's `_proposal` for a new review card.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: the `repeat` reference is an exact full card ID in this thread; no prefix or title matching, and "ambiguous" is reported only from durable evidence (several children, or an unsettled follow-up decision with no stub card).
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: a repeat of a legacy exact review card with a group name is refused (no historical group ID); an ungrouped one is allowed.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: group resolution at freeze time uses the existing name-or-ID `resolveGroup`; every later check uses the frozen ID by strict equality.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: legacy `prose` projection requires more than 240 characters, splits only at the first blank line (head at most 240 characters), and is withheld when the disclosed part contains a condition word (only if, unless, provided that, as long as, except, but not, do not, don't, never, must not, won't).
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: a legacy exact-fields card with no stored offer is projected only when exactly one option has a known review label and a complete canonical block.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: `assertScopedStub` compares the stub's `group` to the frozen group name or ID (case-insensitive) rather than resolving the board, because the check is synchronous; T2 replaces this with ID placement.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: the scoped answer context is added only while the decision is unclassified and for box answers; presses carry no context because the option itself is the binding.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: the answer is bound by the sha256 of the delivered typed text; the context also names the receipt it was delivered under (`proof`).
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: `withFollowUpScope` swallows errors and returns the card unchanged, because a display hook must not break chat for a malformed saved thread.
- 2026-12-10 — Choice: T1, `follow-through-consent.js`: a `duplicate` flag on a stub for an open decision is refused; on an addition decision it is allowed.
- 2026-12-10 — Choice: T1, `card.js`: short `review_stub` copy is any option whose label matches the review type and that shows no labelled field lines; a card showing some field lines must match exactly.
- 2026-12-10 — Choice: T1, `card.js`: the unscoped refusal lives in `validate`, so the CLI and the hub both give the repost instruction.
- 2026-12-10 — Choice: T1, `cards.js`: the review stub path accepts `_review_scope_saved` as visible-scope evidence in place of exact option text.
- 2026-12-10 — Choice: T1, `chat.js`: added the one-line read-path hook for the legacy projection although the file is outside the stated ownership.
- 2026-12-10 — Choice: T1, `API.md`: documented `group` as a name or ID for `open`, and the `GET /threads` limitation.
- 2026-12-10 — Choice: T1, Tests: the existing follow-up fixtures that predate the feature were converted to scoped offers, except the `-consent` `authorize` helper, which stores a pre-upgrade offer on purpose to keep covering former behaviour.

- 2026-12-10 — Dispatched T2 on the integrated T1 tip. Its brief assigns Check Once Built 1–6 and identifies the board snapshot and group deletion seams on the updated main.
- 2026-12-10 — T4's resumed result passed 328 isolated fixture tests on current main and resolved the stylesheet overlap. Acceptance review found an integration mismatch: T1 publishes legacy prose in `summary` and supplies the short option copy separately, while this renderer reads `text` and retains the long option body. Browser reload and up-front repeat messaging still need coverage. Reuse the branch's committed rendering and approved preview fixtures in a fresh attempt on the integrated T1 tip. Keep the preliminary comparison private.

- 2026-12-10 — Dispatched a fresh T4 task using the accepted hub projection and the previous rendering branch. The new comparison must cover the three approved preview states, with full reload and the actual legacy payload covered by the browser gate. The diff scout also confirmed that malformed dependency data must leave the question controls as saved.

- 2026-12-10 — Dispatched T5 using the accepted T1 API and unchanged approved behavior. Its protocol and guide boundary is disjoint from the implementation still under way. Reconcile any source references affected by T2 or T3 after integration.

- 2026-12-10 — T2 worker 5 returned an incomplete report at `e2d1f09d2`. Its focused legacy display change is available, but the requested broader gate silently skipped the missing reservation file and no publication work or Check Once Built 1–6 was completed. Retain T2 for reservation and publication with a more concrete brief. T6 takes the repeat-completion/legacy work after T2. T3 can now run independently because the reservation brief excludes receipt and succession files.

- 2026-12-10 — Redispatched T2 at high effort on a fresh branch after the incomplete attempt. The brief specifies a durable parent reservation and placement/publication order, including the deterministic board-read pause and both deletion orderings.

- 2026-12-10 — Dispatched T3 on accepted T1 with exclusive ownership of receipt recovery and succession. Re-run Check Once Built 7–8 after combining the result with the child publication and repeat work.

- 2026-12-10 — T5 accepted (band: bigger-scout): checked the documented API and sampled source references, then reproduced 78 protocol and 194 machine checks with zero failures. The machine recorded the no-capture checkpoint. Final citation validation stays with the integrated build.
- 2026-12-10 — T2 worker 8 stopped at `62255b957` without implementation. It correctly identified that a nested parent save inside `state.updateThread` would deadlock. Replace that design with a durable board-state reservation keyed by parent and proposal, using the existing distinct board transaction. The parent stub entry still serializes approval and reserves both IDs before side effects.
- 2026-12-10 — Choice: T5, `docs/guide/stubs.md`: placed the standalone question in the existing stubs guide and linked it from the stubs index section.
- 2026-12-10 — Choice: T5, `viewer/test/protocol-rules.test.js`: added one paragraph-level regression test covering the four guidance contracts.
- 2026-12-10 — Choice: T5, `protocol/app/lead.md`: moved the existing stub comparison before scoped consent, so the approved operation is selected before the offer.
- 2026-12-10 — Choice: T5, `docs/guide/review-and-verification.md`: manually remapped the changed source range to the current review-limit passage after the diff script flagged it.

- 2026-12-10 — Dispatched T2 on a fresh xhigh attempt with the board-state checkpoint design. The final T4 result was interrupted by its command runner, with no assertion failures observed before interruption. Re-running the exact browser gate on its committed checkout before acceptance or comparison publication.

- 2026-12-10 — T3 worker 9 saved candidate `8178e2950` and 196 passing tests, but reported Check Once Built 7–8 incomplete. Its tests call transfer and classification directly. The retry will exercise actual successor delivery, exact child application, replay, and queued stops and corrections before any acceptance.

- 2026-12-10 — Redispatched T3 at high effort with explicit fixtures for the real succession and queue path and a separate check for each of the required interruption behaviors.

- 2026-12-10 — T3 worker 11 reached real successor initialization but selected the initialization input by decision ID rather than a delivered receipt. It stopped after two failed fixture runs. Reuse the fixture and narrow selection to the actual private recovery delivery before exercising the remaining scenarios.
- 2026-12-10 — T4's exact rerun on `cd3771f44` passed all 330 tests in Chromium and Firefox. The implementation and the three approved captures passed diff and visual review. Requested a corrected done receipt identifying the full commit and the three final captures.

- 2026-12-10 — T4 accepted (band: bigger-scout): final rendering matches the T1 scope projection, and the exact browser rerun passed all 330 cases. Loaded the approved static phone closed and open and desktop answered previews alongside the captures at their specified sizes. The live app uses its existing chrome, narrow desktop conversation column and disabled-answer styling. The three eligible captures were checkpointed under the corrected result.
- 2026-12-10 — T3 restarted at xhigh with the receipt selector narrowed to owned private recovery input and explicit ordering cases.
- 2026-12-10 — Choice: T4, `thread.js`, `assistant-popup.js`: sessionStorage keys encode the thread and card IDs as a JSON pair; storage errors fall back to memory.
- 2026-12-10 — Choice: T4, `thread.css`, `assistant-popup.css`: use an 8px scope-body top gap and a separate reuse note above disclosure.
- 2026-12-10 — Choice: T4, Browser tests: capture fixtures retain the mockup copy and write screenshots only when `T4_CAPTURE_DIR` is set.
- 2026-12-10 — Choice: T4, Browser tests: invalid short values and malformed open dependency suppress the entire scope, preserving the original options.
- 2026-12-10 — Choice: T4, thread and popup rendering use local helpers and per-surface CSS, per-kind accessible labels, omit empty optional fields, and place disclosure after the choices.
- 2026-12-10 — Choice: T4, use the existing option detail when current scope has no supplied short copy and the card is outside the legacy label-only case.

- 2026-12-10 — T3 worker 12 stored `ab2cb815e`. Real successor delivery returned the original notification and exact scope with a new receipt, but the fixture incorrectly looked for a text visibility field and stopped before effect and ordering checks. The next rung verifies the persisted trailer visibility and uses a well-formed stale-receipt classification.

- 2026-12-10 — Dispatched the Heavy T3 retry to finish the real replacement fixture and ordering evidence from the saved candidate.

- 2026-12-10 — T2 accepted (band: self): read the durable board-state reservation and route gates and reproduced the final 258-test gate. Its restart, paused-board and deletion checks prove T2's first-effect portion of Check Once Built 1 and rows 2, 4, 5 and 6. Checkpointed the no-capture worker result. T6 must link repeat approval and finish the historical group-ID distinction.
- 2026-12-10 — T3 worker 13 confirmed the real successor receipt, the exact answer and scope, persisted private visibility, and one public answer bubble. Its combined public payload check still detected a private marker. Recovery remains unaccepted pending isolation and a narrowly scoped public projection fix. Lead informed.
- 2026-12-10 — Choice: T2, `follow-up-children.js`: store the first decision ID in the ledger to refuse a distinct decision until T6 links the existing result.
- 2026-12-10 — Choice: T2, `threads.js` and `polling.js`: use the already-private `_proposal` field for the child witness and retain it only in the internal list projection, so existing chat privacy rules strip it.
- 2026-12-10 — Choice: T2, `boards.js`: retire reservations immediately in the deletion transaction instead of waiting for a retry to discover the missing group.
- 2026-12-10 — Choice: T2, `routes.js`, `threads.js`, and `boards.js`: also refuse direct chat, stub editing, attachment upload, and board moves while unpublished, closing existing paths that could otherwise use a child by ID.
- 2026-12-10 — Choice: T2, `app-follow-up-reservation.test.js`: use stamped review approvals for restart boundaries and a second normal lead for the direct addition attempt; the offer gate is exercised through `freezeOffer`.

- 2026-12-10 — Dispatched T6 from the accepted T2 reservation interfaces and T3 at Heavy/high from the real successor fixture. T3 will isolate the public recovery marker and test the stored initialization projection alongside the originally approved privacy and ordering scenarios.

- 2026-12-10 — T6 worker 14 saved a partial legacy placement refusal at `0e0c70690` and stopped at the existing r21 fixture that expected by-name placement without historical group ID. The approved Spec settles that conflict. The retry owns the fixture adjustment and explicit repeat-link/restart scenarios.

- 2026-12-10 — Dispatched T6 at high with the concrete repeat-link, replay and original-card recovery sequence. Merged chat and polling regression checks passed all 125 tests after T2.

- 2026-12-10 — T3 worker 15 fixed the private initialization projection and passed Check Once Built 7 end to end. Its three remaining row 8 scenarios exhausted the real continuation and recorded a limit but used a replacement sequence that stopped at the active account hold. Saved `c39e8ce81` for the retry to exercise a supported replacement after that interruption.

- 2026-12-10 — Redispatched T3 at Heavy/xhigh. The brief retains the proven usage interruption and asks for a supported replacement sequence that can take over after the account hold, followed by the exact replay and control-order checks.

- 2026-12-10 — T6 worker 16 saved repeat implementation `264628211` with passing original restart and lost-reply scenarios. Acceptance found that done compares the saved proof without rechecking the live receipt, the approved legacy display-only fallback remains absent, and a recoverable reservation is always described as blocked. Keep this unintegrated and reuse its tested core in a focused retry.

- 2026-12-10 — Dispatched the T6 retry at xhigh with the saved passing repeat core, a live-receipt check, safe legacy prose projection, and recoverable reservation handling. Fetched origin and confirmed the comparison base is still `7875a8312`.

- 2026-12-10 — T3 accepted (band: self): reproduced 252 passing tests. Check Once Built 7 and 8 cover real successor delivery, exact effect, expired usage hold with zero general budget, private replay, and later stop and correction. The older public initialization leak was isolated and fixed. The machine recorded the no-capture checkpoint.
- 2026-12-10 — Choice: T3, `app-follow-up-recovery.test.js` gives the structured account hold a 1.5-second deadline and publishes the existing low-usage fixture reading after expiry.
- 2026-12-10 — Choice: T3, `app-follow-up-recovery.test.js` keeps a launch-only regression to check the held queue and alternate-account idle start independently of recovery.
- 2026-12-10 — Choice: T3, `app-follow-up-recovery.test.js` checks the durable recovery entry, submission, and decision IDs again after opening a fresh hub with receipt lookup still unavailable.
- 2026-12-10 — Choice: T3, Validation uses a scratch-only negative control of the zero-budget transfer to confirm that the replay scenario depends on scoped recovery eligibility.
- 2026-12-10 — Choice: T3, keep a safe initialization marker and selected facts in public projections while leaving the actual successor's input intact.
- 2026-12-10 — Choice: T3, exercise exhausted recovery with a confirmed usage hold and the existing successor path after expiry, then independently lose and reconcile the exact recovery acknowledgement.

- 2026-12-10 — T6 accepted (band: self): reproduced 212 passing tests and verified Check Once Built 1 and 3, including receipt rotation, the original card ID on replay, incomplete reservation recovery, and the legacy display-only path. Its source evidence requires a verifiable original scoped decision for a pending reservation and retains published historical reuse. The separate legacy screenshot was checkpointed.
- 2026-12-10 — Choice: T6, `follow-through-consent.js`: recover an unpublished reservation only when its original scoped decision, consent and group identity remain verifiable; block review-only reservations without that evidence and placed reservations whose child is absent.
- 2026-12-10 — Choice: T6, `follow-up-children.js`: treat an existing reservation placement as matching only when its group and `up_next` lane match; an unexpected placement blocks recovery.
- 2026-12-10 — Choice: T6, `cards.js`: reconstruct the missing public card from the approved repeat payload under the original decision's lead and record its card on the original workflow before linking the repeat.
- 2026-12-10 — Choice: T6, `app-follow-up-repeat.test.js`: simulate receipt rotation by editing stored proof; simulate an unseen placement by throwing after the durable placement, and simulate response loss by discarding the result.
- 2026-12-10 — Choice: T6, `app-follow-up-scope.test.js`: use duplicate selected labels and a saved non-follow-up offer as ambiguity and precedence fixtures.
- 2026-12-10 — Choice: T6, Visual check: seed a selected legacy card in an isolated fake-project fixture and capture its expanded brief with headless Chromium.

- 2026-12-10 — All six tasks are integrated. The merged build at `3a7dda983` passed 702 Node checks and 194 machine checks. The merged browser command was interrupted with exit 143 after 323 passing cases and no assertion failure. Retrying the same two specs and both browsers with the supported four-worker runner setting.

- 2026-12-10 — The integrated browser retry passed all 330 cases in Chromium and Firefox. The integrated evidence in COMPLETION.md includes every Check Once Built row and the named compatibility workflows. Started Full verification with comparison base `7875a8312`.

- 2026-12-10 — Verification 1 reported one conditional legacy display defect and one disclosure spacing defect. Both independent lanes passed the named checks and all Check Once Built rows. Logged the full visual findings and triage, and checkpointed both sets of approved-preview evidence.

- 2026-12-10 — R1-2 accepted after the sub-lead removed the disclosure-only top padding in both surfaces. The 14 targeted browser checks passed in Chromium and Firefox. The separate R1-1 worker start returned hub unavailable. Retrying its same attempt after the service retry interval.

- 2026-12-10 — R1-1 accepted after the sub-lead reproduced the timing condition loss, fixed the guard and passed all 19 scoped-offer and repeat tests. The comparison worker start returned hub unavailable on the same-attempt retry and no worker was created. Both remediation tasks are complete and the next independent round uses the original comparison commit and the first checked tip as its picker base.

- 2026-12-10 — Both verification 2 verdicts were FAIL. Merged the two legacy-phrasing findings and retained the separately verified structured-split recovery gap. Checkpointed the second verifier roster and recorded the two remediation tasks.

- 2026-12-10 — Accepted R2-1 and R2-2 after reproducing both defects and passing all 78 focused Node cases. Structured repeat recovery now uses the original approved button or typed decision and preserves the frozen group identity and original card. Rechecking the revised tip with the previous verified tip as picker base.

- 2026-12-10 — Verification 3 checked `2349e3ead`. Both verifiers confirmed all nine Check Once Built rows, the named compatibility suites and the structured recovery fix, and both reproduced approval wording still hidden on legacy choices. This is the same display gap after two remediation attempts. Checkpointed both approved-preview reports, kept the plan verifying, and referred the surviving condition to the lead. The repository full run remains pending.

### Review-limit candidate

**Spec revision:** `9ca89905ab0734ef27e9fc5c9bf49b36f7aa6bad`

- 2026-12-10 — Collin selected “Keep old wording visible” on card `78685515-6c95-4f18-a911-f4f70a7d564a`. This authorizes remediation of the surviving legacy display gap. Remove prose and keyword inference, preserve original option text where the detail boundary is unverified, and recheck independently before the full suite.

- 2026-12-10 — Verification 4 confirmed the conservative legacy fix. Checkpointed the approved preview comparisons and recorded one required citation correction. The screen differences are existing app layout and control styling from the earlier visual triage. The next verifier checks the citation update before the full run.

- 2026-12-10 — Both independent verifiers passed `6fe4fe642`. Checkpointed both approved-preview reports. The full UTC repository run on that revision exited 0 for all nine suites. Recorded its exact summary in COMPLETION.md. The branch stays local under the user’s instruction.
- 2026-12-11 — The user resumed publication after the message delivery fix shipped. Merged main `9b23fcf70` and resolved the guide citations. The independent check and full-run coverage apply to merge commit `f50c61b9e`. The only full-suite failure matches main. See COMPLETION.md.

**Acceptance:** short follow-up choices with the exact scope available before approval, including legacy cards. Approval binds the exact operation, and ordinary questions keep their existing behavior.

**Checks carried into the build:** Check Once Built 1–9. They cover one child through retries, lost replies and board placement. They also cover typed approval recovery, later stops and private delivery.

**Choice:** `f665dd8f-d260-4d40-9ba9-4204b4882f85` approved Move to build for this Spec revision.

**Approval candidate:** Spec `9ca89905ab0734ef27e9fc5c9bf49b36f7aa6bad`, with Check Once Built 1–9 carried forward.

**Ready check:** Service matched the canonical revision `be105cff311f4e3129934264e79c6c69a27b378f`. The build CLI passed the service readiness check, and Codex preflight passed.

**Build approval:** `56b9e6d9-2b45-4e23-abd4-83e145024926` for approved plan revision `6844c88e1a10b765d497bc89d5f8a1f96ab38ba7`.

Build accepted: approval 56b9e6d9-2b45-4e23-abd4-83e145024926

- 2026-12-10 — Build started; decomposed into T1–T5. T1 and T4 dispatched in parallel (disjoint files); T2 and T3 follow T1; T5 follows T1–T3.

### Agreed mockup set

Question `157061cf-008e-46db-bb4d-40eae15e4ead`, group `ga-001c489b-e44e-45cb-827b-62919be2c2c5`, version `gv-e9be0842-925e-4fb0-8cf1-004e5053f640`.

- `abe77708-1e88-4504-ab69-de00b2dbdd4f` · `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-closed.html` · Phone split offer — scope closed · 390 × 844
- `0cf85d60-ccc7-44bb-8e3e-7f4495b8f651` · `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-open.html` · Phone split offer — scope open · 390 × 844
- `1f331c37-2787-497e-a451-eca3facbd70a` · `docs/plans/short-follow-up-cards/artifacts/mockup-desktop-confirmation.html` · Desktop follow-up confirmation · 1024 × 768
