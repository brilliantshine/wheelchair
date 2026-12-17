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

### Q6: Does a spoken message send on release, or wait for review?
- **Recommendation:** send on release, with a per-browser "Review before sending" setting.

### Q8: Agree the mockups
- **Context:** a designer is drawing the mic button states, listening, speaking, the card
  read-back and the settings.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | Firefox has no built-in speech recognition | Mic button hidden or explained when unsupported | no | Settled: Spec S1 (unsupported browsers show a short note; typing unchanged) |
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
| 6 | Speech to text uses the browser's built-in recognition (`SpeechRecognition` / `webkitSpeechRecognition`), behind a small engine interface so a hosted or local engine can replace it later | User picked "The browser's own" (card 4281f817): free, no keys or server work; accepts audio going to Google/Apple and no project word list | user |
| 7 | Text to speech uses the browser's built-in voices (`speechSynthesis`), behind the same kind of interface | Follows from decision 6: no keys or server route, works on all three target browsers | defaulted |
| 8 | The spoken form of a reply is its opening: the first one or two sentences, skipping code, paths and lists, followed by "more on screen" when anything was cut | User picked "Speak the opening" (card 2953d183): free, instant, on the device | user |
| 9 | A spoken card answer is confirmed by a read-back ("You picked X. Say yes or tap Confirm."); only a spoken yes or the Confirm tap presses the card; no match presses nothing | IDEA.md "What good looks like" already says the app reads the choice back before it counts | defaulted |
| 10 | Only question cards can be answered by voice; other cards that need the user are announced ("A card needs you on screen: <title>") and need a tap | User picked "Question cards only" (card 9f64d101): keeps a misheard word from starting a build | user |
| 11 | The assistant / project-lead pop-up composer gets the same mic as the thread page | It shares the `/messages` and card routes (MAP.md); the designer drew it; the mockup agreement can still drop it | defaulted |

## Spec

To be written in full as decisions land. Items so far:

- **S1 Speech engines.** Recognition uses the browser's built-in speech recognition, and
  spoken replies use the browser's built-in voices. Both sit behind one small browser-side
  interface (start/stop listening with partial and final text; speak/stop) so another engine
  can replace either without touching the composer or cards. No server route, key or
  service is added. Where recognition is missing (Firefox, or Safari with dictation off),
  the mic button shows a short "Voice isn't available in this browser" note instead of
  listening; typing is unchanged. Wheelchair stores no audio.
- **S2 Spoken form of a reply.** With spoken replies on, a new lead reply is spoken as its
  opening: the first one or two sentences of prose, at most about 40 words. Fenced code,
  inline code, file paths, URLs, tables and list items are skipped, never read. If anything
  was cut, the app adds "More on screen." The full reply is always in the chat. No model
  call is made.
- **S3 Confirming a spoken card answer.** After the user speaks an answer to a card, the app
  matches it to one option and reads it back: "You picked <label>. Say yes or tap Confirm."
  A Confirm and Cancel control show on the card. Only a spoken yes or tapping Confirm
  presses the card, through the same press call a button tap uses. Anything else, silence
  or no clear match presses nothing.
- **S4 Which cards voice answers.** Only `question` cards can be answered by voice: a spoken
  answer matching an option becomes that option's press; otherwise, if the card has its
  own-words box, the transcript goes into that box (shown, not sent) for the user to send.
  Every other card kind that waits on the user (approval, needs, sudo, command, permit,
  reach, private_secret, check) is announced as "A card needs you on screen: <title>" when
  spoken replies are on, and is never pressed by voice.
- **S5 Where the mic appears.** The thread page composer and the assistant / project-lead
  pop-up composer, using the same voice code.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
- 2026-12-17: First mockups published as gallery version `gv-3c6b3d92-bf44-4946-990b-fdbb596eb8c6` (9 screens, from designer result 79815258). Agreement question waits behind the open design question.
