---
slug: voice-mode
status: done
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

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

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
| 12 | After you stop talking, the words stay in the message box for you to check and send; a per-browser "Review before sending" setting (on by default) can be turned off to send straight away | User picked "Hold it for me to check" (card cd9b62e8) | user |
| 13 | Leaving the page (tab hidden, phone locked) stops listening and keeps the words so far in the box; it also stops speaking | Browsers cut audio for hidden pages anyway; keeping the text loses nothing | defaulted |
| 14 | Mockups agreed: all nine files of version `gv-3c6b3d92-bf44-4946-990b-fdbb596eb8c6` (question `a351c32a-2970-4441-9be3-1ff8246436ac`, group `ga-740e3bfa-73c6-40f4-b917-fcae84e23bda`), in order: mockup-composer-ready-phone (390x844), mockup-composer-ready-desktop (1280x800), mockup-listening-phone, mockup-speaking-phone, mockup-question-reading-phone, mockup-question-confirm-phone, mockup-mic-unavailable-phone, mockup-voice-settings-phone, mockup-popup-composer-phone (each 390x844), all under docs/plans/voice-mode/artifacts/ | User picked "Approve all nine"; first version kept | user |
| 15 | Watch list settled: Firefox gets the unavailable note (S1); the CSP is left alone since it does not govern mic access (S7); hidden page stops listening and speech (S7) | Settled by the lead from MAP.md | defaulted |
| 16 | A question card becomes the voice target only right after it is read aloud (card-answer mode, S4); otherwise the mic fills the message box | The agreed mockups use one composer mic, so speech needs an unambiguous target | defaulted |
| 17 | Level meter driven by the recognizer's own events, no second mic capture | Round 1 intent finding: `getUserMedia` alongside recognition can break recognition on Android and double-prompt on Safari; IDEA only needs a visible sign | review-round-1 |
| 18 | Every open question card gets a Read aloud button that reads it and makes it the voice target | Round 1 intent finding: otherwise a card already waiting could never be answered by voice | review-round-1 |
| 19 | One voice controller per page (one listener, one speech queue, one card target); shortcut follows focus, then the open pop-up, then the thread composer | Round 1 findings from both lanes | review-round-1 |
| 20 | Speech is primed by the switch, Read aloud and the first tap/key press; a refused item shows "Tap to turn on spoken replies" | Round 1 intent finding: iPhone Safari and Chrome block speech without a gesture | review-round-1 |
| 21 | Question cards are answered by voice only through the card's own Answer by voice button (read, then listen for that card); composer mics and the shortcut never answer cards. Supersedes 16, 18 and the card-target parts of 19 | Rounds 1–3 each found upheld major routing problems with a composer mic answering cards across two composers and two pop-up conversations; cutting the routing removes the whole class | review-round-3 |
| 22 | Answering question cards by voice is split into its own follow-up thread "Answer question cards by voice", which depends on this one; decisions 9, 10 (answering part) and 21 move with it. This thread only reads question cards aloud. IDEA.md What and What good looks like updated, item moved to Not doing | User picked "Split it off" on split question `5c3f9636-520c-4af3-bcbc-3f9cc0573c14` (round 3) | idea-change |
| 23 | IDEA.md "What good looks like" PC bullet reworded: words are ready to check and send, or sent straight away by setting | Aligns with the user's "Hold it for me to check" (card cd9b62e8); no change in intent | idea-change |
| 24 | Decision 18 (Read aloud button) and the Read-aloud part of 20 move with the split (D22); reading a card already waiting at page load is left to that thread | Round 4 intent finding: those entries contradicted the post-split Spec | review-round-4 |
| 25 | The mic is an icon only, centred and the same size as the buttons beside it. Supersedes the 48 px size and the "Voice"/"Cancel" labels | Collin, reviewing #394: the label is one more thing in the bar and the button looked off centre | user |
| 26 | The "Spoken replies" switch moves into the thread's ⋯ menu; the assistant and project lead pages get a ⋯ menu for it. "Tap to turn on spoken replies" shows above the box | Collin picked "In the ⋯ menu" while reviewing #394 | user |
| 27 | The mic button finishes and keeps the words (checkmark); a ✕ in the "Mic on" strip discards. Words on screen survive a slow recognizer, and typing while the mic is on is kept | Collin asked for these fixes while reviewing #394: "Cancel" kept or even sent the words, and two paths lost text | user |
| 28 | Voice notices (such as "Voice input isn't available") show just above the message box, not in the chat flow as the mockup drew them | Keeps the notice beside the control it is about on both the thread page and the pop-up, as #394 already built it | defaulted |

## Spec

```mermaid
flowchart LR
  subgraph Browser["Browser page (thread page or pop-up)"]
    Mic["Mic button / shortcut"] --> Rec["Browser speech recognition"]
    Rec -->|"live words"| Box["Message box"]
    Box -->|"you tap Send, or review off"| Send["Existing send (/messages)"]
    Poll["Existing chat poll"] -->|"new lead reply"| Short["Short spoken form (S2)"]
    Poll -->|"new question card"| Read["Question + choices, 'Tap a choice on screen'"]
    Poll -->|"other card needing you"| Ann["'A card needs you on screen'"]
    Short --> Q["One speech queue"]
    Read --> Q
    Ann --> Q
    Q --> Voice["Browser voices"]
    Stop["Stop speaking / mic / shortcut"] -.->|"stops"| Voice
  end
  Send --> Hub["Hub and lead (unchanged)"]
  Hub --> Poll
```

The diagram shows the flow below; no card is answered by voice in this thread.

Voice for the existing chat and cards, entirely in the browser. No hub route, server
change, key, service or agent/protocol rule changes. Decisions 1–14 are the source of each
item.

### S1 Speech engines and the shared module
- New file `viewer/pages/voice.js` exposing `window.WCVoice`. It holds all voice behaviour
  for both composers. Pure helpers (S2 shortening, setting defaults) are also exported for Node with the dual-environment pattern of
  `viewer/pages/theme-palette.js:4` (`if (typeof module === 'object' && module.exports)`).
- Recognition: browser built-in `SpeechRecognition` or `webkitSpeechRecognition`, language
  `en-US`, `interimResults: true`, `continuous: true` while listening. Speech: browser
  `speechSynthesis` / `SpeechSynthesisUtterance`.
- Both sit behind one small engine interface inside `voice.js`
  (`listen({onPartial, onFinal, onLevel, onError}) -> {stop, abort}` and
  `speak(text, {voice, rate}) -> {stop}`), so another engine can replace either later
  without touching composer or card code. Only the browser engines are built now.
- Level meter: driven only by the recognizer's own events (`soundstart`/`speechstart`
  raise it, `soundend`/`speechend` lower it, each partial result pulses it), with the
  agreed mockup's look. No `getUserMedia` call is made: recognition is the only mic
  capture, so there is one permission prompt and nothing competes for the mic.
- Unsupported (no recognition constructor, e.g. Firefox): the mic button stays visible but
  tapping it shows the "Voice input isn't available" note (S7) instead of listening; the
  shortcut does the same. Spoken replies still work where `speechSynthesis` exists; the
  switch is hidden where it does not.
- Wheelchair stores no audio. Nothing voice-related is sent to the hub except what the
  existing send call already sends.

### S2 Spoken form of a reply
`WCVoice.spokenForm(markdown)` returns the text to speak:
- Drop fenced code blocks, inline code, tables, list items, headings' markup, URLs, file
  paths (tokens containing `/` or a dotted file extension), and Markdown syntax.
- Take the first one or two sentences of the remaining prose, at most 40 words (cut at a
  word boundary).
- If anything was dropped or cut, append "More on screen."
- If nothing speakable is left, the result is "New reply. More on screen."
- No model call.

### S3 Question cards are read, not answered, by voice
Answering a card by voice is split into its own follow-up thread (D22). In this thread no
card is ever pressed, filled or answered by voice: composer mics and the shortcut only fill
their message box (S6), and cards keep their existing buttons and own-words box unchanged.
Question cards are only read aloud (S8). Leave room for the follow-up: card reading goes
through `WCVoice` so a later per-card control can reuse it.

### S4 Announcing other cards
When spoken replies are on, a newly arrived card of kind `approval`, `needs` (lead-posted),
`sudo`, `command`, `permit`, `reach`, `private_secret`, or `check` with a broken step is
announced as "A card needs you on screen: <title or question>". No other card kinds are
spoken.

### S5 Where the mic appears
- Thread page composer (`viewer/pages/thread.js` / `thread.html` / `thread.css`) and the
  assistant / project-lead pop-up composer (`viewer/pages/assistant-popup.js` /
  `assistant-popup.css`, loaded by `viewer/pages/nav.js:352-359`; `voice.js` is loaded
  wherever these load, before `assistant-popup.js`). Both use `WCVoice`; no second
  implementation. On pages other than the thread page only the pop-up has a mic.
- **One voice controller per page.** `WCVoice` owns a single controller per page: at most
  one listening session and one speech queue, shared by everything on
  the page. Starting to listen anywhere stops any other listening session first. A mic button
  targets its own composer. The shortcut targets the composer of the conversation that
  contains focus (its composer, transcript or cards, including a card's own-words box); if
  focus is in neither conversation, the pop-up when it is open, otherwise the thread page composer. Where
  neither exists (a page other than the thread page with the pop-up closed) the shortcut
  does nothing.
- Layout follows the agreed mockups (below), except where D25–D27 changed it: the mic is an icon
  with no visible label, centred, the same size as the buttons beside it (thread: 44 px on phone,
  36 px on desktop; pop-up: 36 px) and evenly spaced. The "Spoken replies" switch is in the
  thread's ⋯ menu; nothing sits above the message box unless the mic is on or a voice notice shows.

### S6 Talking
- Phone and pointer: tap the mic to start, tap again to stop; pressing and holding for
  at least 400 ms makes release stop it (hold-to-talk).
- PC: hold the shortcut (default Ctrl+Shift+Space) while the app tab has focus, including
  while focus is in a text box; release stops. A shortcut press released within 200 ms does
  nothing (no listening is kept, nothing changes). The shortcut is changeable in Settings
  (S9); it must include Ctrl, Alt or Meta plus one other key.
- Esc, or the ✕ button in the "Mic on" strip, discards: listening stops, the words this session
  spoke are removed from the box, anything typed meanwhile stays, and nothing is sent.
- Typing, pasting, deleting or sending while listening is never overwritten by later speech. If the
  edit touches the phrase still being recognised, that phrase stays as
  edited and only words spoken after it are added; other phrases still being recognised are
  corrected as usual.
- While listening: words fill the target live (partial text, replaced by final text), the
  level meter moves, a "Mic on" sign and "Listening" label show, the mic button becomes
  a checkmark, "Finish voice input". The icon and accessible name change, never colour alone.
- Message box target: spoken words are appended to any existing draft (separated by a
  space); attachments, drafts and project-lead IndexedDB drafts are untouched. When
  listening stops: with "Review before sending" on (default) the text stays for the user
  to edit and send; with it off, the composer's normal send runs (same `/messages` call,
  queue and pending bubble as a typed send, `viewer/pages/thread.js:1198-1219,6826-6857`).
- Finishing waits up to 1.5 seconds for the browser's last correction, then keeps the words on
  screen even if the browser never marked them final.
- Nothing heard (no words at all): show "I didn't catch that" for 3 seconds, send nothing,
  change nothing.
- Starting to listen stops any speech in progress (S8).

### S7 Mic safety and page lifecycle
- Recognition, the only microphone capture (S1), runs only while listening, always with the
  visible "Mic on" sign, and is stopped when listening ends for any reason.
- `visibilitychange` to hidden (tab switch, phone lock): stop listening, keep the final
  and partial text so far in the box (not sent, even with review off), and cancel speech.
- Mic refused (`not-allowed` / `service-not-allowed`) or unsupported: the note
  "Voice input isn't available." with a one-line reason ("Your browser blocked microphone
  access." / "This browser doesn't support voice input.") and "You can keep typing below.";
  typing unchanged. Network or other recognition errors: "Voice input stopped: <short
  reason>", text so far kept.
- No header or policy is added that blocks the microphone; `viewer/server.js` CSP is left
  as it is (it does not govern mic access).

### S8 Spoken replies
- One "Spoken replies" switch in the thread page's ⋯ menu (D26), off by default, saved per
  browser. The pop-up shows no switch (as in its agreed mockup) and follows the same
  `voice-spoken` setting.
- **Unlocking speech.** Browsers (iPhone Safari, and Chrome before any interaction) refuse
  speech that does not follow a user gesture. Turning the switch on and the first tap or key press anywhere on the page after load each "prime" speech by
  calling `speak` with a silent (empty or zero-volume) utterance inside that gesture. If a
  queued item is refused or never starts within 2 seconds, it is kept and a **Tap to
  turn on spoken replies** control shows above the message box; tapping it primes speech and plays
  the waiting item. Speech never fails silently.
- While on and the page is visible: each lead or assistant reply in the thread page's
  conversation, and in the conversation the pop-up is showing while it is open, that arrives
  after the switch was turned on or after the page loaded, is spoken in its S2 form; each
  new open question card is read as its question, then "Choices:" and each option as
  "<letter>, <label>" (just "<label>" for mockup-approval questions, which show no letters,
  `viewer/pages/thread.js:5280-5290` vs `:5307`), then "Tap a choice on screen." Reading
  never starts listening. Other cards are announced
  (S4). Items already on screen when the page loads or the switch turns on are
  not spoken. Items are spoken one at a time in arrival order; a newer item waits for the
  current one.
- Only the conversation's own lead/assistant replies are spoken; user bubbles, app notices,
  hidden traffic and other cards are not.
- A "Stop speaking" control shows while speaking. Tapping it, tapping the mic, or pressing
  the shortcut stops speech at once and clears the waiting items. Stopping speech never
  sends anything or stops any agent.
- Speech failure other than a refusal (`speechSynthesis` error event): that item is
  skipped and the chat is unchanged; refusals follow "Unlocking speech" above.

### S9 Settings
Per browser in `localStorage`, shown on the Settings page beside "Enter to send"
(`viewer/pages/settings.js:894-912`) with the same "Applies to this browser only" style:
- `voice-spoken` — Spoken replies, `0`/`1`, default off.
- `voice-review` — Review before sending, `0`/`1`, default on.
- `voice-shortcut` — Push-to-talk shortcut, default `Ctrl+Shift+Space`; set by pressing
  the new combination; invalid combinations are refused with a note.
- `voice-voice` and `voice-rate` — voice (from `speechSynthesis.getVoices()`, default the
  browser's default English voice) and speed (0.75×–1.5×, default 1×).
A missing or unreadable value uses the default. The composer's spoken replies switch
writes the same `voice-spoken` key.

### S10 Docs and routers
- `viewer/AGENTS.md`: add a row for `pages/voice.js`.
- `docs/guide/`: add a voice section (how to talk, spoken replies, cards read aloud and
  announced, browser support, privacy: audio goes to Google in Chrome and Apple in Safari,
  wheelchair keeps none) to `docs/guide/threads.md`, the voice settings to
  `docs/guide/settings.md`, the pop-up mic to `docs/guide/assistant-and-project-lead.md`,
  that new question cards are read aloud and other cards announced (still answered on
  screen) to `docs/guide/cards.md`, and an entry in
  `docs/guide/README.md`.

### S11 Not doing (from IDEA.md)
Answering any card by voice, and reading aloud a card already waiting when the page loads
(both for the split thread "Answer question cards by voice", D22, D24).
No hands-free mode (mic never reopens by itself), no voice detection to interrupt speech,
no pressing of non-question cards by voice, no per-request undo, no screenshot marking, no
server, hub or protocol change, English only.

### Mockups

| File | Screen / state | Size |
|---|---|---|
| `docs/plans/voice-mode/artifacts/mockup-composer-ready-phone.html` | Thread composer, ready | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-composer-ready-desktop.html` | Thread composer, ready | 1280x800 |
| `docs/plans/voice-mode/artifacts/mockup-listening-phone.html` | Listening, live transcript | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-speaking-phone.html` | Lead reply being spoken | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-question-reading-phone.html` | Question card read aloud | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-question-confirm-phone.html` | Spoken answer read-back | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-mic-unavailable-phone.html` | Mic unavailable | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-voice-settings-phone.html` | Voice settings | 390x844 |
| `docs/plans/voice-mode/artifacts/mockup-popup-composer-phone.html` | Pop-up composer with mic | 390x844 |

The mockups' sample texts are illustrative. Where a mockup and this Spec differ in
behaviour, the Spec wins; layout and look follow the mockups. The read-back screen
(`mockup-question-confirm-phone.html`) belongs to the split card-answering thread (D22)
and is not built here; in `mockup-question-reading-phone.html` only the reading state
applies.

### Validation
Browser tests inject fake `SpeechRecognition`, `getUserMedia` and `speechSynthesis` with
`page.addInitScript` so no real mic or speaker is used.
- `npm --prefix viewer test -- test/voice.test.js` (new): `spokenForm` (code,
  paths, lists dropped; 40-word cap; "More on screen."; empty case), setting defaults and
  invalid stored values.
- `npm --prefix viewer run test:browser -- test/app-voice.spec.js` (new, added to
  `viewer/test/firefox-specs.js` because it checks phone geometry): mic button matches its
  neighbours at phone and desktop width (D25); shortcut hold fills the box live and keeps it with review on; review off
  sends through `/messages`; <200 ms press does nothing; Esc discards; existing draft and
  attachment kept; hidden page stops listening and keeps text; mic refused and unsupported
  notes; spoken replies speak only new lead replies, skip code, and Stop speaking cancels;
  approval card is announced and not pressed; pop-up composer has a working mic; Settings
  rows save to `localStorage`. In Firefox the spec runs with the injected fake.
  Also covered: one press of the shortcut with both composers present starts exactly one
  recognition, in the focused composer; the shortcut on a non-thread page with the pop-up
  closed does nothing; a refused first `speak` shows "Tap to turn on spoken replies" and
  tapping it plays the item; no `getUserMedia` call is made.
  Cards: with spoken replies on, a new question card is read with its question, lettered
  choices and "Tap a choice on screen."; composer mics and the shortcut never press, fill
  or answer any card (a question card's own-words box stays untouched while dictating).
- Existing specs stay green: `npm --prefix viewer run test:browser -- test/app-send-now.spec.js test/app-threads.spec.js test/app-private-secret-card.spec.js test/app-chat-stability.spec.js`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| If the pop-up is destroyed (not closed) while listening — the assistant turned off in another tab, the pop-up's thread deleted, or a project switch on desktop Projects with the assistant off mid-dictation — recognition keeps running with no "Mic on" sign (`assistant-popup.js` `destroy()` does not refresh voice) | Rare path: needs dictation in the pop-up and, at the same moment, a config change in another tab, a deletion, or a selection change with the assistant off; the browser's own mic indicator still shows; no leak or permission bypass | verification-3 |
| With a project lead's Scheduled panel opened during dictation (added by main, merged in), the first Escape closes that panel and the mic keeps listening; a second Escape discards (`project-schedule.js:494-503` handles Escape before `voice.js:960-965`) | Rare path: needs the Scheduled panel opened mid-dictation; the outcome is one extra key press, the "Mic on" sign stays visible, nothing is sent or lost silently | lead-check |
| On a 320px-wide screen with a native-agent lead (added by main, merged in) and the "Tap to turn on spoken replies" button showing, the message box is only about 26px wide (`thread.css` phone composer grid) | Rare path: needs a 320px screen, a native lead and the unlock prompt at once; at 320px the composer already overlaps without native controls; the prompt goes away after one tap; nothing is lost or sent | lead-check |
| The browser never says whether a phrase it stops mentioning was folded into the one before or dropped. It is taken as folded when the earlier phrase gains words or digits in the same update, else its words stay (`voice.js` `hearPhrases`, `saysMore`). A drop that coincides with such a gain loses the phrase; a fold with no gain shows it twice | Rare path: browsers finish all the speech they showed, so a drop is itself unusual and must coincide with a gain; no rule can tell the two apart from what the browser sends | lead-check |
| Replacing a spoken word with the identical text while the mic is on, then discarding, removes it (`voice.js` `takeTypedEdits` sees no change) | Rare path: needs an edit that changes nothing, then a discard | lead-check |
| Typing between the space Wheelchair added and the first word of a phrase still being recognised (such as an opening quote) counts as editing that phrase, so its later correction is not applied | Rare path: needs the caret placed inside an unfinished phrase and a correction right after; the phrase stays exactly as shown, as S6 says for an edited phrase | lead-check |
| Typing punctuation after an unfinished phrase, when the browser then splits those same words into two phrases, puts a space before the punctuation (`voice.js` `writePhrase`) | Rare path: needs the typing and a re-split of the same words together; one space, nothing lost | lead-check |
| Editing the second of two phrases the browser is still recognising, just before it joins them into one, can leave both versions in the box (`voice.js` `hearPhrases`) | Rare path: needs an edit inside the moment before a phrase is final and a join at that moment; visible in the box, nothing lost | lead-check |
| Editing a phrase the browser is still recognising, when it then also corrects an earlier word of that phrase, keeps the edit but misses words added by that same update (`voice.js` `writePhrase`) | Rare path: needs an edit to an unfinished phrase plus a correction before the edit point; the typed text stands and the missing words are visible as missing | lead-check |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | On a real iPhone (Safari) and a real Android phone (Chrome), over the Tailscale HTTPS address: tap the mic and speak; the words fill the message box live and stay there for review. | review-round-1 |
| C2 | Same phones, spoken replies on: a new lead reply is spoken in its short form (after at most one "Tap to turn on spoken replies" tap per page load). | review-round-1 |
| C3 | Same phones, spoken replies on: a new question card is read aloud with its choices (card answering moved to the split thread, D22). | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-17

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.1-terra; cross-family: yes.

**Input:** `81d18d4c1` (Spec as committed there). **Outcome:** unclean (10 counted findings, all resolved by Spec fixes; 1 check-once-built).

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Unmatched transcript could overwrite typed text in the card's own-words box | upheld (thread.js:3983 keeps a saved draft there) | S4: append, never replace; test added |
| mechanics | major | Two composers, one shortcut: no single target | upheld | S5 one controller per page; shortcut target rule; test added (D19) |
| mechanics | minor | `that's right` cannot match after punctuation is stripped | upheld | S3 lists normalised phrases |
| mechanics | minor | Mockup-approval questions show no option letters | upheld (thread.js:5280-5290 vs 5307) | S4/S8 letters only where shown |
| intent | major | Spoken replies may never play on iPhone Safari / Chrome without a gesture | upheld | S8 Unlocking speech; test added (D20) |
| intent | major | A question card already waiting can never be answered by voice | upheld | S4 Read aloud control (D18) |
| intent | major | Level meter's second mic capture can break recognition | upheld | S1 meter from recognizer events (D17) |
| intent | major | Which composer voice belongs to when both are present | upheld, same as mechanics finding 2 (not counted twice) | S5 (D19) |
| intent | minor | Pop-up mockup has no Spoken replies switch | upheld | S8: pop-up has no switch, follows the setting |
| intent | minor | Chat sentence can land in the card box during card-answer mode | upheld | S4 Send to the lead instead |
| intent | minor | No check on the three real browsers | check-once-built | C1–C3 |
| intent | minor | Guide pages for the pop-up and cards missing from S10 | upheld | S10 adds both |

### Round 2 — 2026-12-17

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.1-terra; cross-family: yes.

**Input:** `c5ac37a00`. **Outcome:** unclean (6 counted findings, all resolved by Spec fixes).

**Changed since Round 1** (diff `81d18d4c1..c5ac37a00`, Spec only):
- S1: level meter now driven by recognizer events; no `getUserMedia`.
- S3: yes phrases listed in normalised form.
- S4: new Read aloud control; card-answer mode rewritten (one target, starts on any read-aloud, "Type a message instead"); letters only where shown; unmatched text appended, never replacing; Send to the lead instead.
- S5: one voice controller per page; shortcut target rule; pop-up mic on other pages.
- S8: switch only on the thread page; Unlocking speech with "Tap to turn on spoken replies"; replies spoken from both conversations; refusal vs error.
- S10: two more guide pages.
- Validation: added coverage lines. New Check Once Built C1–C3. Decisions 17–20.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | major | One page-wide card target collides with "a mic targets its own composer": speech can land in the other conversation's card | upheld (assistant-popup.js:987-996 renders its own cards) | S4/S5: one target per conversation, matched only from that conversation's composer; test added |
| mechanics | minor | Shortcut on a non-thread page with the pop-up closed has no target | upheld | S5: does nothing |
| both | minor | S7 still names a meter stream after S1 dropped it | upheld | S7 reworded |
| intent | minor | Rewrite dropped "ends when a later item is read aloud" (D16) | upheld | S4 end condition restored |
| intent | minor | Read-back silent when the card was read via Read aloud with the switch off | upheld | S3 speaks it in that case |
| intent | minor | "Where voice is supported" ambiguous for Read aloud in Firefox | upheld | S4: Read aloud needs speech; target needs recognition |

### Round 3 — 2026-12-17

**Lanes:** intent: claude; mechanics: other family; cross-family: yes (recorded at start).

**Input:** `7a0d050e0`. **Outcome:** unclean (6 counted findings, all resolved by the D21 redesign and S3/S8 wording).

**Changed since Round 2** (diff `c5ac37a00..7a0d050e0`, Spec only):
- S3: read-back also spoken when the card was read via Read aloud.
- S4: Read aloud needs speech only; target needs recognition; one card target per conversation, matched only from that conversation's composer; end condition "any later item read aloud" restored.
- S5: one target per conversation; shortcut does nothing with no composer.
- S7: microphone wording (no meter stream).
- Validation: added coverage lines.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Pop-up holds two conversations; one pop-up target can be answered from the other | upheld (assistant-popup.js:3-12, 750-767) | removed by D21: the card's own button listens |
| intent | major | After Read aloud focus is on the card, so the shortcut fills the pop-up instead of answering | upheld | removed by D21: shortcut never answers cards |
| intent | minor | Firefox reading still says "Say your choice" | upheld | S3/S8 closing sentence by capability |
| mechanics | minor | Auto-read path ignores the recognition requirement | upheld | S8: reading never starts listening; S3 button by capability |
| intent | minor | End condition never fires with spoken replies off | upheld | removed by D21 (no card-answer mode) |
| both | minor | Read-back would count as "a later item read aloud" | upheld | removed by D21 |

### Round 4 — 2026-12-17

**Lanes:** intent: claude; mechanics: other family; cross-family: yes (recorded at start).

**Input:** `eb8c1d4f9`. **Outcome:** clean (7 counted minor findings, all fixed; no upheld blocking or major).

**Changed since Round 3** (diff `7a0d050e0..eb8c1d4f9`, IDEA.md and PLAN.md):
- Split (D22): answering cards by voice moved to its own thread. S3 now says cards are read, never answered, by voice; per-card buttons, matching, read-back and their tests removed; S1 helper list, S4, S5, S8 (closing sentence, unlocking), S11, Validation, C3 and the Mockups note updated.
- IDEA.md: What, What good looks like and Not doing updated for the split; PC bullet reworded to match holding words for review (D23).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | major (intent) / minor (mechanics) | S10 still documents answering cards by voice | downgraded to minor: S3 and S11 state plainly that no card is answered by voice, so a careful reader reconciles it; fixed anyway | S10 reworded |
| intent | minor | S7 still closes a read-back panel | upheld | clause removed |
| intent | minor | S1 still names card press calls | upheld | "the existing send call" |
| intent | minor | Shortcut with focus in a thread card's own-words box goes to the pop-up | upheld (thread.js:5297) | S5: conversation containing focus |
| intent | minor | D18 and D20 not superseded | upheld | D24 |
| intent | minor | IDEA constraint about spoken card answers still applies here | upheld | IDEA constraint marked for the follow-up |
| intent | minor | Reading a card already waiting at load dropped without a home | upheld | S11 names it for the split thread (D24); the stub points at this plan |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Voice module and thread page: `WCVoice` (engines, one controller, speech queue, spoken form, settings helpers), thread composer mic, Spoken replies switch, notes, new reply/card speech (S1–S8) | `viewer/pages/voice.js` (new), `viewer/pages/thread.js`, `thread.html`, `thread.css`, `viewer/test/voice.test.js` (new), `viewer/test/app-voice.spec.js` (new), `viewer/test/firefox-specs.js` | heavy / gpt-6.1-terra, effort xhigh (rung 3: effort step on Heavy) | wc-f818032e3681-worker-4 | `npm --prefix viewer test -- test/voice.test.js`; `npm --prefix viewer run test:browser -- test/app-voice.spec.js test/app-send-now.spec.js test/app-threads.spec.js test/app-private-secret-card.spec.js test/app-chat-stability.spec.js` | done |
| T2 | Pop-up composer mic and voice Settings rows (S5, S8 pop-up, S9); voice.js fixes from T1 review (blur only ends shortcut sessions; Stop speaking always visible); shared card classification | `viewer/pages/voice.js`, `assistant-popup.js`, `assistant-popup.css`, `nav.js` (pop-up loading), `settings.js`, `settings.html`, `settings.css`, `thread.js` (card classification call only), `viewer/test/app-voice.spec.js`, `viewer/test/voice.test.js` | standard / gpt-6-luna, effort xhigh (rung 1: effort step) | wc-f818032e3681-worker-6 | `voice.test.js`; `app-voice.spec.js`; `app-assistant-popup app-assistant app-assistant-phone app-private-secret-card app-settings app-settings-hold app-send-now app-threads app-chat-stability` specs | done |
| T3 | Guide pages and viewer router for voice (S10) | `docs/guide/threads.md`, `settings.md`, `assistant-and-project-lead.md`, `cards.md`, `README.md`, `viewer/AGENTS.md` | light / gpt-6-luna (attempt 2: exact-text brief) | wc-f818032e3681-worker-8 | links resolve; every `Source:` line points at real lines | done |
| T4 | Speak in English by default: set the utterance language to en-US in browserSpeak (S9 default English voice, S11 English only); shift guide Source lines into voice.js | `viewer/pages/voice.js`, `viewer/test/app-voice.spec.js`, guide `Source:` lines | light / gpt-6-luna | wc-f818032e3681-worker-9 | `voice.test.js`; `app-voice.spec.js` | done |
| T5 | Remediation 1: spoken form strips heading markup on every line, drops file names before sentence punctuation, keeps decimals (S2) | `viewer/pages/voice.js` (spoken-form helpers only), `viewer/test/voice.test.js` | light / gpt-6-luna | wc-f818032e3681-worker-10 | `voice.test.js`; `app-voice.spec.js` | done |
| T6 | Remediation 1: Esc while listening in the pop-up discards and leaves the pop-up open (S6) | `viewer/pages/assistant-popup.js` (`onKeydown` only), `viewer/test/app-voice.spec.js` | light / gpt-6-luna | wc-f818032e3681-worker-11 | `app-voice.spec.js`; `app-assistant-popup.spec.js` | done |
| T7 | Remediation 1: put every guide `Source:` reference back on its line (repo law), after T5 and T6 merge | `docs/guide/*.md` (`Source:` lines only) | light / gpt-6-luna | wc-f818032e3681-worker-12 | remap script reports 0 differ; only Source lines changed | done |
| T8 | Remediation 2: arrow and numpad push-to-talk shortcuts match their key codes (S6, S9) | `viewer/pages/voice.js` (four lines, in place), `viewer/test/voice.test.js`, `viewer/test/app-voice.spec.js` | light / gpt-6-luna | wc-f818032e3681-worker-13 | `voice.test.js`; `app-voice.spec.js` | done |
| T9 | Remediation 2: closing the pop-up while listening stops the mic and keeps the words (S7) | `viewer/pages/voice.js` (refresh line, new helper after `speakCard`), `viewer/pages/assistant-popup.js` (`shut()` last line), `viewer/test/app-voice.spec.js` | light / gpt-6-luna | wc-f818032e3681-worker-14 | `app-voice.spec.js`; `app-assistant-popup.spec.js` | done |

## Log
- 2026-12-17: First mockups published as gallery version `gv-3c6b3d92-bf44-4946-990b-fdbb596eb8c6` (9 screens, from designer result 79815258). Agreement question waits behind the open design question.
- 2026-12-17: Mockup agreement question `a351c32a-2970-4441-9be3-1ff8246436ac` posted (group `ga-740e3bfa-73c6-40f4-b917-fcae84e23bda`, version `gv-3c6b3d92-bf44-4946-990b-fdbb596eb8c6`, key `voice-mockups-1`), proposing all nine files in gallery order.
- 2026-12-17: Pending review decision (round 3): split offer for "answering question cards by voice" (S3), which drew upheld major findings in rounds 1, 2 and 3 while no other part drew any in round 3. Proposed stub: title "Answer question cards by voice", depends on this thread. Card receipt recorded below once posted.
- 2026-12-17: Split offer posted as question `5c3f9636-520c-4af3-bcbc-3f9cc0573c14` (round 3).
- 2026-12-17: Split decided (question `5c3f9636`, "Split it off"). Outstanding stub handoff: post `stub` with review_approval `5c3f9636-520c-4af3-bcbc-3f9cc0573c14`, title "Answer question cards by voice", depends_on_parent true, summary exactly as saved on the question's review_stub. Not done yet.
- 2026-12-17: Stub handoff complete: stub card `0e93c3f7-9bc3-40a0-8d72-7389da96b75a` ("Answer question cards by voice").
- 2026-12-17 — Decomposed into T1 (voice module and thread page), T2 (pop-up mic and Settings rows, after T1: shares `app-voice.spec.js` and needs `WCVoice`), T3 (guide and router, after T2 so `Source:` lines point at built code). Check Once Built C1–C3 need real phones: sub-lead-owned, recorded in COMPLETION.md as checks for the user.
- 2026-12-17 — T1 attempt 1 (wc-f818032e3681-worker, standard / gpt-6-luna) sent back (band: bigger-scout): hit its fails-twice guardrail; `voice.js` was 119 dense lines with no engine layer; 2 of ~20 required browser tests; no screenshots; its new composer row broke `app-threads.spec.js:745` desktop (passes on the base, checked). Old-history prepends would have been spoken. Brief rewritten with eleven binding fixes; escalated one rung (effort to xhigh, same tier), fresh branch, session wc-f818032e3681-worker-2.
- 2026-12-17 — T1 attempt 2 (wc-f818032e3681-worker-2, standard / gpt-6-luna xhigh) sent back (band: self, 2544 lines; I read the thread wiring): voice module, notes, shortcut and dictation tests pass and the 377 existing specs pass, but it hit the fails-twice guardrail. Cause of 4 failures found: assistant entry keys are `base#1` while voice times are keyed by `base`, so replies were never spoken. Older-history fixture never reached Load older messages; no screenshots or composer measurements; Choices 'none' though the diff makes several. Escalated one rung to Heavy (effort was already xhigh) on the same branch (`--replaces`), session wc-f818032e3681-worker-3, with a focused brief.
- 2026-12-17 — T1 attempt 3 (wc-f818032e3681-worker-3, heavy / gpt-6.1-terra) sent back: the reply-key fix landed and the reply speech, queue, refusal and older-history scenarios now pass (70 of 80 browser runs on its first run), but the new compact-thread reply test failed twice, regressions were not run to completion (an `app-assistant` composer geometry failure was met with an unverified `thread.css` padding change), and no screenshots or measurements. Escalated one rung (Heavy, effort xhigh) on the same branch, session wc-f818032e3681-worker-4, with a close-out brief. Next rung would be Critical, which needs the lead's say-so.
- 2026-12-17 — T1 accepted (band: self, ~3100 lines; I read voice.js and the thread wiring in full and re-ran voice.test.js 17/17, app-voice.spec.js 78 passed + 2 capture skips, and the six regression specs 423 passed). Merged at 7b4251da1. Comparison checkpoint voice-T1-accept. Two follow-ups for T2 found in my read: window blur stops any listening session (brief said shortcut sessions only; a phone permission prompt could end the first listen), and when the reply/card anchor is gone the Stop speaking control has nowhere to show and the fallback anchor picks the first assistant bubble.
- 2026-12-17 — Choice: T1, voice.js: a missing option label falls back to its title, then "Option N".
- 2026-12-17 — Choice: T1, thread.js: sudo announced only while waiting; command only while waiting or starting.
- 2026-12-17 — Choice: T1, thread.js: answered, retracted and replaced cards are never spoken.
- 2026-12-17 — Choice: T1, thread.js: `.col-main` is the thread conversation root for the shortcut focus rule.
- 2026-12-17 — Choice: T1, voice.js/thread.css: Stop speaking and "Reading short reply" sit beneath the item being spoken (per mockup-speaking-phone).
- 2026-12-17 — Choice: T1, thread.css: personal-assistant composer padding reduced to fit the 48 px mic in the existing box.
- 2026-12-17 — Choice: T1, thread.js: on a long (compact) thread, a reply arriving while the reader is scrolled up is spoken when it is drawn, after they return to the latest messages.
- 2026-12-17 — Choice: T1, voice.js: mic button label is "Voice" / "Cancel"; tapping Cancel stops and keeps the words (S6); only Esc discards.
- 2026-12-17 — Choice: T1, voice.js: spoken-form path rule also drops decimals such as "3.5" (dotted tokens).
- 2026-12-17 — T2 dispatched (wc-f818032e3681-worker-5, standard / gpt-6-luna). Boundary widened to voice.js and thread.js's card call (T1 merged, so no overlap) to carry the two T1 review fixes and one shared card classification for both pages.
- 2026-12-17 — T2 attempt 1 (wc-f818032e3681-worker-5) sent back (band: bigger-scout, sonnet scout): hit the fails-twice guardrail with 3 scenarios failing and 1 missing, the broad regression never re-run after its fix. Review found: re-opening the pop-up would speak replies that arrived while closed; replies without an id never spoken; Stop speaking lost on every pop-up redraw; speed setting narrowed to four values (changing T1); conversationRoot was the transcript only; two test fixtures broken (unreleased keys, Settings opened without waiting). Brief rewritten with 13 fixes; escalated one rung (effort xhigh) on the same branch, session wc-f818032e3681-worker-6.
- 2026-12-17 — T2 accepted (band: bigger-scout, sonnet scout): 12 of 13 fixes done; fix 5 only partly (the T1 rate test gained an `Infinity` invalid case instead of a pure revert, which strengthens it; accepted). I re-ran voice.test.js 19/19, app-voice.spec.js 122 passed + 4 skipped, and the nine regression specs 797 passed + 2 skipped. Merged at 1bd6fb10e. Comparison checkpoint voice-T2-accept. Shared card classification moved from thread.js into voice.js (`speakCard`) unchanged.
- 2026-12-17 — Choice: T2, pop-up composer: mic placed before Send (`micBefore`), visible mic label hidden, 48 px.
- 2026-12-17 — Choice: T2, pop-up baseline: voiceSeen / voiceHighWater / voiceBaselinePending kept per conversation; after open (and on conversation switch) the baseline is taken from the first fresh poll, then speaking resumes.
- 2026-12-17 — Choice: T2, pop-up reply keys: voice key from item id, else timestamp, else sorted position, plus occurrence count; never text.
- 2026-12-17 — Choice: T2, voice.js: Stop speaking falls back to the open composer, then any attached composer, when its reply anchor is gone; anchors resolve by message id then voice key.
- 2026-12-17 — Choice: T2, voice.js: mic touch-action and text-selection protections inline in the shared mic builder.
- 2026-12-17 — Choice: T2, Settings: Voice and Speed kept as separate rows (Spec lists them separately; mockup groups them); each row's hint ends "Applies to this browser only."
- 2026-12-17 — Choice: T2, Settings: English voices sorted first; a saved voice no longer available shows Browser default; Spoken replies disabled with a note when speech synthesis is missing; a failed write shows "This browser would not save it".
- 2026-12-17 — Choice: T2, Settings: Speed offers four presets plus the stored in-range value when it is not a preset; Escape cancels shortcut capture; `voiceschanged` bound once and repaints only while You is shown; Voice block placed between Enter and Theme.
- 2026-12-17 — T3 dispatched (wc-f818032e3681-worker-7, standard / gpt-6-luna): guide pages and viewer router per S10.
- 2026-12-17 — Integrated-build check (scout mapping S1–S9 to code): `browserSpeak` never sets the utterance language, so with no voice chosen a non-English phone reads replies in a non-English voice (S9 says the browser's default English voice). Added T4 (light), to run after T3 merges because it shifts voice.js lines that T3 cites. sudo/command announced only while waiting/starting is T1's logged choice (a finished card no longer needs you); recorded as a deviation in COMPLETION.md.
- 2026-12-17 — T3 attempt 1 (wc-f818032e3681-worker-7) sent back (band: scout, haiku): all deliverables present and links resolve, but several sentences overstate the code ("leaving the page" stops listening; unlock control "appears once"; "More on screen." always; shortcut fallback incomplete; sudo/command announced without the waiting qualifier), Edge missing from the privacy line, and the HTTPS and privacy sentences cited PLAN.md instead of code. Rewrote as an exact-replacement brief (light, transcription; not an escalation) on the same branch, session wc-f818032e3681-worker-8.
- 2026-12-17 — T3 accepted (band: scout, haiku): all nine exact replacements present, nothing else changed; I re-ran the brief's Source-line and README-anchor checks (both pass). No screens: comparison checkpoint voice-T3-accept as no-evidence.
- 2026-12-17 — Choice: T3, docs/guide/README.md: new voice entries placed first in their sections (Threads, Cards and decisions, Personal assistant and project lead, Settings and appearance), and the two threads.md answers placed above the existing ones.
- 2026-12-17 — Choice: T3, docs/guide/threads.md: kept a sentence that a phone must use the Tailscale HTTPS address because browsers only allow the microphone on a secure page (browser behaviour, not wheelchair code).
- 2026-12-17 — Choice: T3, docs/guide/threads.md: privacy line names Edge (Microsoft) besides Chrome (Google) and Safari (Apple), added in my attempt-2 brief.
- 2026-12-17 — T4 dispatched (wc-f818032e3681-worker-9, light / gpt-6-luna).
- 2026-12-17 — T4 accepted (band: scout, haiku): exact change, all 14 shifted guide references point at the same code; I re-ran voice.test.js 19/19, app-voice.spec.js 122 passed + 4 skipped, and the guide Source/anchor checks. Comparison checkpoint voice-T4-accept (no screens).
- 2026-12-17 — Choice: T4: none reported; none visible in the diff (worker didn't add choices beyond the brief; I listed 0).
- 2026-12-17 — All tasks done. Integrated-build checks run by me (voice Node 19/19, voice browser 122 + 4 skips on the T4 tip; nine regression specs 797 + 2 skips on the T2 tip; guide Source and anchor checks). C1–C3 recorded in COMPLETION.md as checks for the user on real phones. Status set to verifying.
- 2026-12-17 — Verification attempt 1 (wc-f818032e3681-verifier, gemini top tier, round 6271e442) FAIL with 3 gaps: S2 spoken form (heading markup after the first line; file names before punctuation), S6 Esc also closes the pop-up, repo law (210 guide Source references shifted by this change's insertions). Comparison checkpoint voice-verify-1. All three must-fix, no rare paths. REMEDIATION-1.md: T5 and T6 in parallel, then T7.
- 2026-12-17 — T5 (wc-f818032e3681-worker-10) and T6 (wc-f818032e3681-worker-11) dispatched, light / gpt-6-luna, --provider gpt.
- 2026-12-17 — T5 accepted (band: scout, haiku): the four changes and three tests as briefed, no existing test changed; voice.js change matches my prototype except the heading text is not trimmed (whitespace is collapsed later, same result). I re-ran voice.test.js 22/22 and app-voice.spec.js 122 + 4 skips. Comparison checkpoint voice-T5-accept (no screens).
- 2026-12-17 — Choice: T5, voice.js stripProse: heading text not trimmed before the end-punctuation check; an empty heading line (`## `) becomes a lone period (malformed input, no visible effect after punctuation cleanup).
- 2026-12-17 — T6 accepted (band: scout, haiku): exact one-line change and the briefed test; I re-ran app-voice.spec.js + app-assistant-popup.spec.js, 232 passed + 4 skips. Comparison checkpoint voice-T6-accept (no screens).
- 2026-12-17 — Choice: T6, app-voice.spec.js: the new Esc test checks partial words only (no final result) before Esc.
- 2026-12-17 — T7 dispatched (wc-f818032e3681-worker-12, light / gpt-6-luna, --provider gpt). Dry run on the T6 merge: 230 references to remap, 0 need review, 0 differ.
- 2026-12-17 — T7 accepted (band: scout, haiku): only Source line numbers changed in 14 guide files; my own check of all 939 endpoints in the changed Source lines found each holds the same line text as at its base commit; the scout confirmed the verifier's three examples now point at syncJump, the command-expiry options and #load-older/#jump-bottom. Worker needed one nudge to send its result. Comparison checkpoint voice-T7-accept (no screens).
- 2026-12-17 — Choice: T7: none reported; none visible in the diff (I listed 0).
- 2026-12-17 — Remediation 1 complete (3 of 3 gaps fixed). Integrated checks on 51802a684: voice Node 22/22, voice + pop-up browser 232 + 4 skips, guide checks pass. COMPLETION.md gains a Remediation 1 section; its Spec coverage line numbers moved to this tip. Starting verification attempt 2 (picker base b984cf8f0).
- 2026-12-17 — Verification attempt 2 (wc-f818032e3681-verifier-2, gemini top tier, round b17bfff7) FAIL: Remediation 1's three gaps confirmed fixed; two new gaps, S6/S9 arrow and numpad shortcuts saved but never matched, and S7 closing the pop-up leaves the mic running without its sign. Both must-fix, no rare paths. name-guard failure confirmed on main (not a gap). Comparison checkpoint voice-verify-2. REMEDIATION-2.md: T8 then T9 (both touch voice.js).
- 2026-12-17 — T8 dispatched (wc-f818032e3681-worker-13, light / gpt-6-luna, --provider gpt).
- 2026-12-17 — T8 accepted (band: scout, haiku): four in-place edits as briefed, voice.js line count unchanged (1463), Node and browser tests as briefed, no existing test changed. I re-ran voice.test.js 23/23 and app-voice.spec.js 126 + skips. Comparison checkpoint voice-T8-accept (no screens).
- 2026-12-17 — Choice: T8: none reported; none visible in the diff (I listed 0).
- 2026-12-17 — T9 dispatched (wc-f818032e3681-worker-14, light / gpt-6-luna, --provider gpt).
- 2026-12-17 — T9 accepted (band: scout, haiku): three exact edits (in-place refresh line, helper after speakCard, in-place shut() line; assistant-popup.js line count unchanged) and the briefed test. I re-ran voice.test.js 23/23 and app-voice.spec.js + app-assistant-popup.spec.js 236 + 4 skips. Comparison checkpoint voice-T9-accept (no screens).
- 2026-12-17 — Choice: T9, app-voice.spec.js: the test asserts the fake recognizer was stopped or aborted (either), and finds Close by its button role and name.
- 2026-12-17 — Choice: T9, voice.js: the closed-registration check runs on every WCVoice.refresh() (pop-up draw, thread renderChat, pop-up close), not only on close.
- 2026-12-17 — Remediation 2 complete (2 of 2 gaps fixed). On f4d398164: voice Node 23/23, voice + pop-up browser 236 + 4 skips (T9 tip, same code), Settings spec 248 + 2 skips; every guide Source reference unchanged since 73078f308 (0 differ). COMPLETION.md gains a Remediation 2 section and its Spec coverage line numbers moved to this tip. Starting verification attempt 3 (picker base 73078f308).
- 2026-12-17 — Verification attempt 3 (wc-f818032e3681-verifier-3, gemini top tier, round 135fd349) checked 0f1f2388f: Remediation 2's two gaps confirmed fixed; one gap marked Rare path (pop-up destroyed while listening) judged rare under realism.md and recorded in Accepted Risks; merged list empty, so PASS. Comparison checkpoint voice-verify-3.
- 2026-12-17 — Full run on 0f1f2388f twice and on the comparison commit f78ec313b once (scratch clone): all three fail the same four suites (viewer-browser 1, viewer-node 124 timeout, machine 124 timeout, test-support 1). Evidence in COMPLETION.md; asked the lead whether to treat the branch-only flaky failures as baseline.
- 2026-12-18 — The user chose to rerun the full tests. Full run 3 on 0f1f2388f (idle start) failed the same four suites; 8 failing tests are not confirmed on f78ec313b, so the gate is not met. Run file by file, the only viewer-node, machine and test-support failures are three files that fail the same way on f78ec313b. Evidence in COMPLETION.md; reported to the lead, build result held.
