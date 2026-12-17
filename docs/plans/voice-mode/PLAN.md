---
slug: voice-mode
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-17
---

# Voice mode

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

**Map:** `MAP.md` and `docs/maps/voice-browser-surfaces.md`.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: What turns speech into text?
- **Context:** No speech code exists in the viewer today. Browsers have built-in speech
  recognition (Chrome desktop and Android send audio to Google; iPhone Safari uses Apple's,
  needs Siri/dictation on). A hosted service needs a key and a streaming route through the
  hub. A model on the server needs a GPU for live speed.
- **Options:** browser built-in; hosted service through the hub; model on the server.
- **Recommendation:** browser built-in. No server work, no key, no cost, covers the three
  target browsers. Cost: no project word list, audio goes to Google or Apple.

### Q2: What turns replies into speech?
- **Context:** Browsers have built-in voices (`speechSynthesis`) on all three targets; quality
  varies by device. A hosted voice sounds better but needs a key and a route.
- **Recommendation:** browser built-in; may be defaulted after Q1.

### Q3: What short form of a reply is spoken?
- **Context:** IDEA.md rules out changing how leads work, so leads will not write a spoken
  line. Options: the app speaks the opening sentence or two, skipping code, paths and
  lists; or an extra model call summarises each reply.
- **Recommendation:** the app speaks the opening sentences, says "more on screen" when it
  cut anything.

### Q4: Which cards can be answered by voice?
- **Context:** Question cards (options and own-words box) map directly. Approval (Start
  building), needs (Keep going), root and run-a-command cards are higher stakes.
- **Recommendation:** question cards only; other cards are announced ("a card needs you on
  screen") but answered by tapping.

### Q5: How is a spoken card answer confirmed?
- **Recommendation:** the app reads back the matched option ("You picked X. Say yes or tap
  Confirm."); only a yes or the Confirm tap presses the card. No match means nothing is
  pressed.

### Q6: Does a spoken message send on release, or wait for review?
- **Recommendation:** send on release, with a per-browser "Review before sending" setting.

### Q7: Which screens get voice?
- **Context:** The thread page and the assistant / project-lead pop-up have separate
  composers sharing the same routes.
- **Recommendation:** both, since they share routes; or thread page only in this thread.

### Q8: Agree the mockups
- **Context:** a designer is drawing the mic button states, listening, speaking, the card
  read-back and the settings.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Firefox has no built-in speech recognition | Mic button hidden or explained when unsupported (if Q1 = browser) | no | |
| 2 | Page CSP has no microphone directive and no Permissions-Policy header | Confirm mic and speech work under the current headers | no | |
| 3 | Phone screen locking or tab hidden stops audio | Define what happens to listening and speaking | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode: thorough | User's choice on the plan-depth card | user |
| 2 | Scope reshaped from the external spec to voice for the existing chat and cards, in the viewer | User picked "Plan the reshaped version" after the spec review | user |
| 3 | Voice settings are per browser (localStorage), beside Enter to send | Mic and speaker differ per device; matches `enter-sends` | defaulted |
| 4 | Speech is stopped by tapping the mic, pressing the shortcut or a Stop speaking control, not by detecting the user's voice | Detecting voice over the speaker needs an always-open mic, which is hands-free mode (Not doing) | defaulted |
| 5 | Code blocks, diffs, file paths and logs are never spoken | IDEA.md "What good looks like" | defaulted |

## Spec

To be written as decisions land.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
