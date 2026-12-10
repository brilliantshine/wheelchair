---
slug: short-follow-up-cards
status: ready-for-review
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
- For a new consent confirmation of a saved proposal, accept an explicit reference to the earlier question in this thread. Resolve it server-side before storing the card, freeze the same normalized child fields and bind them to the designated affirmative follow-up choice. Reject missing, cross-thread, mismatched or ambiguous sources and invalid choice bindings. Both questions show the same saved scope after reload, lead replacement or restart. If scope changes, offer the new scope for approval on its own card.
- At stub creation, check the accepted decision and exact match of all five fields before creating or changing a child. Keep the current review and ordinary consent paths distinct. Preserve typed answers, current authority checks, unused approval, retry safety and one child per decision. A question, condition, change to scope or decline does not approve the saved child. Preserve the rules for unscoped ordinary consent and existing independent workflow authority. Opening the details, an earlier answer or display of saved details does not authorize the later confirmation.
- Project only the data the user needs to read the brief. Keep approval receipts, tokens, ledgers, and source bookkeeping private. Read verifiable older five-field content conservatively for display on both the original split and its later confirmation, preserving the short option prose where present. Malformed, incomplete or ambiguous older text stays readable as originally saved, and existing recovery and authorization rules still apply. No state migration or inferred approval from the display.
- Targeted Node checks: `npm --prefix viewer test -- test/app-follow-through-r21.test.js test/app-follow-through-r25.test.js test/app-follow-through-r19-check.test.js test/protocol-rules.test.js`. Cover acceptance and rejection at the normal card and stub entry points, exact-field changes, restart and retry, no public internal fields, authorization boundaries for legacy questions and compatibility with ordinary cards.

### Compatibility checks for other question cards

- Only opt into the new rendering and exact-scope consent checks when the card has valid follow-up scope data. Keep the existing button, typed answer, dismissal and withdrawal paths for other cards. Use the existing routing for plan and fix consent, mockup approval, package roadmap confirmation and overlap questions. Review the unchanged callers of any shared helper touched by the implementation.
- Run `npm --prefix viewer test -- test/app-questions.test.js test/app-follow-through-consent.test.js test/app-gallery.test.js test/app-packages.test.js`. In review and verification, explicitly check plain questions, plan and fix consent, mockup approval, and package roadmap confirmation. In the browser checks above, verify a plain question still submits its option and its own-words answer through the current controls without a scope disclosure.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

### Agreed mockup set

Question `157061cf-008e-46db-bb4d-40eae15e4ead`, group `ga-001c489b-e44e-45cb-827b-62919be2c2c5`, version `gv-e9be0842-925e-4fb0-8cf1-004e5053f640`.

- `abe77708-1e88-4504-ab69-de00b2dbdd4f` · `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-closed.html` · Phone split offer — scope closed · 390 × 844
- `0cf85d60-ccc7-44bb-8e3e-7f4495b8f651` · `docs/plans/short-follow-up-cards/artifacts/mockup-phone-split-open.html` · Phone split offer — scope open · 390 × 844
- `1f331c37-2787-497e-a451-eca3facbd70a` · `docs/plans/short-follow-up-cards/artifacts/mockup-desktop-confirmation.html` · Desktop follow-up confirmation · 1024 × 768
